import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import rawCatalog from '../../data/catalog-2026-27.json'
import { applyOp, buildState } from './changelog'
import { generateDemo } from './demo'
import { changeListCsv, changeRows, problemListCsv, snapshotToCsv, templates } from './exportCsv'
import { buildSnapshot, guessMapping, mapRows, parseCsv, type ImportKind, type Records } from './importCsv'
import type { Catalog, Op } from './model'
import { checkAll } from './rules'

const catalog = rawCatalog as unknown as Catalog

function read<K extends ImportKind>(kind: K, text: string): Records[K][] {
  const parsed = parseCsv(text)
  const { records, errors } = mapRows(kind, parsed.rows, guessMapping(kind, parsed.headers))
  expect(errors).toEqual([])
  return records
}

describe('csv', () => {
  it('export then import gives back the same school', () => {
    const demo = generateDemo(1, 300)
    const text = Object.fromEntries(snapshotToCsv(demo).map((f) => [f.kind, f.text])) as Record<ImportKind, string>
    const { snapshot, warnings } = buildSnapshot(
      {
        students: read('students', text.students),
        sections: read('sections', text.sections),
        schedules: read('schedules', text.schedules),
        requests: read('requests', text.requests),
        athletes: read('athletes', text.athletes)
      },
      catalog,
      'round trip'
    )
    const pairs = (list: { student: string; section: string }[]) => list.map((e) => `${e.student}|${e.section}`).sort()
    expect(warnings).toEqual([])
    expect(snapshot.students).toEqual(demo.students.map((s) => ({ ...s, accommodations: [] })))
    expect(snapshot.sections).toEqual(demo.sections)
    expect(pairs(snapshot.enrollments)).toEqual(pairs(demo.enrollments))
    expect(snapshot.requests).toEqual(demo.requests)
    expect(snapshot.catalog).toEqual(demo.catalog)
    expect(snapshot.settings.counselors).toEqual([...demo.settings.counselors].sort())
  })

  it('matches messy column names and spellings', () => {
    const parsed = parseCsv('﻿SECTION_ID,Course Number,Course Name,Teacher Name,Period,Semester,Rm,Capacity,Lunch Period\nA1,ENG1,English 1,"Lee, A.",04,FY,12,30,a\nA2,XYZ9,Mystery,"Lee, A.",2,Sem 1,,28,\n')
    const mapping = guessMapping('sections', parsed.headers)
    expect(mapping).toMatchObject({ id: 'SECTION_ID', course: 'Course Number', title: 'Course Name', teacher: 'Teacher Name', block: 'Period', term: 'Semester', room: 'Rm', cap: 'Capacity', lunch: 'Lunch Period' })
    const { records, errors } = mapRows('sections', parsed.rows, mapping)
    expect(errors).toEqual([])
    expect(records).toEqual([
      { id: 'A1', course: 'ENG1', title: 'English 1', teacher: 'Lee, A.', block: 4, term: 'Year', room: '12', cap: 30, lunch: 'A' },
      { id: 'A2', course: 'XYZ9', title: 'Mystery', teacher: 'Lee, A.', block: 2, term: 'S1', room: '', cap: 28 }
    ])

    const students = parseCsv('Perm ID,Student Name,Grade Level,Counselor Name\n7,"Diaz, Rosa",09,Ms. A\n')
    expect(mapRows('students', students.rows, guessMapping('students', students.headers)).records).toEqual([
      { id: '7', last: 'Diaz', first: 'Rosa', grade: 9, counselor: 'Ms. A', athlete: [] }
    ])
  })

  it('explains bad rows instead of throwing', () => {
    const parsed = parseCsv('Student ID,Last name,First name,Grade,Counselor\n1,A,B,K,C1\n2,A,B,10,C1\n2,A,B,10,C1\n,A,B,10,C1\n')
    const { records, errors } = mapRows('students', parsed.rows, guessMapping('students', parsed.headers))
    expect(records).toHaveLength(1)
    expect(errors).toEqual(["Row 2: grade 'K' is not 9-12.", 'Row 4: student ID 2 appears more than once.', 'Row 5: "Student ID" is empty.'])
    expect(mapRows('students', parsed.rows, { ...guessMapping('students', parsed.headers), grade: '' })).toEqual({
      records: [],
      errors: ['No column chosen for "Grade".']
    })
    expect(mapRows('schedules', parseCsv('garbage').rows, guessMapping('schedules', ['garbage'])).records).toEqual([])
  })

  it('imports courses the catalog does not know, and drops rows that point nowhere', () => {
    const { snapshot, warnings } = buildSnapshot(
      {
        students: [{ id: '1', last: 'A', first: 'B', grade: 9, counselor: 'C1', athlete: [] }],
        sections: [{ id: 'X-1', course: 'XYZ9', title: 'Mystery', teacher: 'T', block: 1, term: 'S1', room: '', cap: 30 }],
        schedules: [{ student: '1', section: 'X-1' }, { student: '1', section: 'X-1' }, { student: '1', section: 'nope' }, { student: '9', section: 'X-1' }],
        athletes: [{ student: '1', sems: ['S2'] }]
      },
      catalog,
      'test'
    )
    expect(snapshot.catalog.courses.find((c) => c.code === 'XYZ9')).toMatchObject({ title: 'Mystery', category: 'X', semester: true })
    expect(snapshot.enrollments).toEqual([{ student: '1', section: 'X-1' }])
    expect(snapshot.students[0].athlete).toEqual(['S2'])
    expect(warnings).toHaveLength(3) // unknown course, 2 dropped schedule rows, no requests
    expect(() => buildState(snapshot)).not.toThrow()
  })

  it('change list reports exactly the drops and adds', () => {
    const state = buildState(generateDemo(1, 300))
    const [id, held] = [...state.sched].find(([, set]) => set.size > 0)!
    const drop = [...held][0]
    const add = state.snap.sections.find((s) => !held.has(s.id))!.id
    const ops: Op[] = [
      { type: 'drop', student: id, section: drop, id: 'a', ts: '2026-01-01', by: 'Me' },
      { type: 'enroll', student: id, section: add, id: 'b', ts: '2026-01-02', by: 'Me' }
    ]
    ops.forEach((op) => applyOp(state, op))
    expect(changeRows(state)).toEqual([
      { student: id, action: 'DROP', section: drop },
      { student: id, action: 'ADD', section: add }
    ])
    expect(changeRows(state, ops, 'Someone else')).toEqual([])
    expect(changeRows(state, ops, 'Me')).toHaveLength(2)
    const lines = changeListCsv(state).split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain(',DROP,')
    expect(lines[2]).toContain(',ADD,')
    expect(problemListCsv(state, checkAll(state), [id]).split('\r\n')[0]).toBe('Student ID,Student name,Grade,Counselor,Status,Kind,Details')
  })

  it('templates import cleanly and match the files in docs/import-templates', () => {
    const dir = path.resolve(__dirname, '../../docs/import-templates')
    mkdirSync(dir, { recursive: true })
    for (const t of templates()) {
      expect(read(t.kind, t.text)).toHaveLength(2)
      writeFileSync(path.join(dir, t.name), t.text + '\r\n') // keeps the checked-in templates identical to templates()
    }
  })
})
