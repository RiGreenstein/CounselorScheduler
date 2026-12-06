import { describe, expect, it } from 'vitest'
import catalogJson from '../../data/catalog-2026-27.json'
import type { State } from './changelog'
import { OFF7, type Catalog, type IssueType } from './model'
import { checkAll, checkStudent, overCapSections } from './rules'
import { course, mini, section, student } from './testkit'

const types = (state: State, id = 's1'): IssueType[] => checkStudent(state, id).map((i) => i.type)
const only = (state: State, type: IssueType, id = 's1') => checkStudent(state, id).filter((i) => i.type === type)

const A = course('A')
const B = course('B')
const C = course('C')

describe('checkStudent', () => {
  it('returns nothing for a clean schedule', () => {
    const state = mini({
      courses: [A, B, C],
      sections: [section('a', 'A', 2), section('b', 'B', 3), section('c', 'C', 4, { lunch: 'A' })],
      students: [student('s1')],
      requests: { s1: ['A', 'B', 'C'] },
      enrolled: { s1: ['a', 'b', 'c'] },
      required: [{ grade: 9, label: 'A', anyOf: [['A']] }],
      minLoad: 3
    })
    expect(checkStudent(state, 's1')).toEqual([])
    expect(checkAll(state).get('s1')).toEqual([])
    expect(checkStudent(state, 'nobody')).toEqual([])
  })

  it('conflict: two classes in one block, but not two halves of the year', () => {
    const clash = mini({
      courses: [A, B],
      sections: [section('a', 'A', 1, { term: 'S1' }), section('b', 'B', 1)],
      students: [student('s1')],
      enrolled: { s1: ['a', 'b'] }
    })
    const [issue] = only(clash, 'conflict')
    expect(issue).toMatchObject({ severity: 'error', block: 1, sem: 'S1' })
    expect(issue.message).toBe('A and B are both in block 1 in semester 1.')

    const halves = mini({
      courses: [A, B],
      sections: [section('a', 'A', 1, { term: 'S1' }), section('b', 'B', 1, { term: 'S2' })],
      students: [student('s1')],
      enrolled: { s1: ['a', 'b'] }
    })
    expect(types(halves)).toEqual([])
  })

  it('duplicate: same course in two sections, reported once', () => {
    const state = mini({
      courses: [A],
      sections: [section('a1', 'A', 1), section('a2', 'A', 2), section('a3', 'A', 3)],
      students: [student('s1')],
      enrolled: { s1: ['a1', 'a2', 'a3'] }
    })
    expect(types(state)).toEqual(['duplicate'])
  })

  it('underload: counts real classes per semester', () => {
    const off = course(OFF7, { placeholder: true })
    const parts = {
      courses: [A, B, C, off],
      sections: [section('a', 'A', 1), section('b', 'B', 2), section('c', 'C', 3, { term: 'S1' as const }), section('off', OFF7, 7)],
      students: [student('s1', { athlete: ['S1', 'S2'] })],
      minLoad: 3
    }
    const both = only(mini({ ...parts, enrolled: { s1: ['a', 'b', 'off'] } }), 'underload')
    expect(both).toHaveLength(1)
    expect(both[0].message).toBe('Only 2 classes all year; grade 9 needs at least 3.')
    expect(both[0].sem).toBeUndefined()

    const one = only(mini({ ...parts, enrolled: { s1: ['a', 'b', 'c'] } }), 'underload')
    expect(one).toHaveLength(1)
    expect(one[0].sem).toBe('S2')
  })

  it('gap: two or more empty blocks between the first and last class; one is normal', () => {
    const parts = { courses: [A, B], students: [student('s1')], enrolled: { s1: ['a', 'b'] } }
    expect(only(mini({ ...parts, sections: [section('a', 'A', 1), section('b', 'B', 3)] }), 'gap')).toEqual([])
    const gaps = only(mini({ ...parts, sections: [section('a', 'A', 1), section('b', 'B', 4)] }), 'gap')
    expect(gaps).toHaveLength(2)
    expect(gaps[0]).toMatchObject({ severity: 'warn', block: 2 })
    expect(gaps[0].message).toContain('all year')
  })

  it('semesterHole: half-year class with nothing in the other half, not also a gap', () => {
    const state = mini({
      courses: [A, B, C],
      sections: [section('a', 'A', 1), section('b', 'B', 2, { term: 'S1' }), section('c', 'C', 3)],
      students: [student('s1')],
      enrolled: { s1: ['a', 'b', 'c'] }
    })
    expect(types(state)).toEqual(['semesterHole'])
    expect(only(state, 'semesterHole')[0]).toMatchObject({ block: 2, sem: 'S2', course: 'B' })
  })

  it('missingRequired: needs every code of one option', () => {
    const parts = {
      courses: [A, B, C],
      sections: [section('a', 'A', 1), section('b', 'B', 2), section('c', 'C', 3)],
      students: [student('s1'), student('s2', { grade: 10 })],
      required: [{ grade: 9 as const, label: 'A, or B with C', anyOf: [['A'], ['B', 'C']] }]
    }
    const missing = mini({ ...parts, enrolled: { s1: ['b'], s2: ['b'] } })
    expect(types(missing)).toEqual(['missingRequired'])
    expect(only(missing, 'missingRequired')[0].message).toContain('A, or B with C')
    expect(types(missing, 's2')).toEqual([]) // other grade
    expect(types(mini({ ...parts, enrolled: { s1: ['b', 'c'] } }))).toEqual([])
  })

  it('gradeIneligible: class not open to the grade', () => {
    const state = mini({
      courses: [course('A', { title: 'AP Psychology', grades: [11, 12] })],
      sections: [section('a', 'A', 1)],
      students: [student('s1')],
      enrolled: { s1: ['a'] }
    })
    expect(only(state, 'gradeIneligible')[0].message).toBe('AP Psychology is not open to 9th graders.')
    expect(types(state)).toEqual(['gradeIneligible'])
  })

  it('wrongLevel: replaces notScheduled and notRequested for the pair', () => {
    const state = mini({
      courses: [course('CHEM', { family: 'CHEM' }), course('CHEMH', { family: 'CHEM' })],
      sections: [section('c', 'CHEM', 1), section('h', 'CHEMH', 2)],
      students: [student('s1')],
      requests: { s1: ['CHEMH'] },
      enrolled: { s1: ['c'] }
    })
    expect(types(state)).toEqual(['wrongLevel'])
    expect(only(state, 'wrongLevel')[0]).toMatchObject({ severity: 'error', course: 'CHEMH', section: 'c' })
  })

  it('notScheduled and notRequested', () => {
    const parts = {
      courses: [A, B, C],
      sections: [section('a', 'A', 1), section('b', 'B', 2), section('c', 'C', 3)],
      students: [student('s1')]
    }
    const state = mini({ ...parts, requests: { s1: ['A', 'C'] }, enrolled: { s1: ['a', 'b'] } })
    expect(only(state, 'notScheduled')).toMatchObject([{ severity: 'error', course: 'C' }])
    expect(only(state, 'notRequested')).toMatchObject([{ severity: 'warn', course: 'B' }])
    // No requests on file: nothing to compare against.
    expect(types(mini({ ...parts, enrolled: { s1: ['a', 'b'] } }))).toEqual([])
  })

  it('alternate requests are never "not scheduled" and never "not requested"', () => {
    const state = mini({
      courses: [A, B],
      sections: [section('a', 'A', 1), section('b', 'B', 2)],
      students: [student('s1')],
      enrolled: { s1: ['a', 'b'] }
    })
    state.requests.set('s1', [
      { student: 's1', course: 'A' },
      { student: 's1', course: 'B', alt: true }
    ])
    expect(types(state)).toEqual([])
    state.sched.get('s1')!.delete('b')
    expect(types(state)).toEqual([])
  })

  it('lunch: block 4 class with no lunch', () => {
    const parts = { courses: [A], students: [student('s1')], enrolled: { s1: ['a'] } }
    expect(types(mini({ ...parts, sections: [section('a', 'A', 4)] }))).toEqual(['lunch'])
    expect(types(mini({ ...parts, sections: [section('a', 'A', 4, { lunch: 'B' })] }))).toEqual([])
  })

  it('seventhOff: off without the roster; an athlete with a 7th block class is fine', () => {
    const off = course(OFF7, { placeholder: true })
    const sections = [section('a', 'A', 6), section('off', OFF7, 7), section('b', 'B', 7)]
    const run = (athlete: ('S1' | 'S2')[], ids: string[]) =>
      only(mini({ courses: [A, B, off], sections, students: [student('s1', { athlete })], enrolled: { s1: ids } }), 'seventhOff')

    expect(run([], ['a', 'off'])).toMatchObject([{ severity: 'error' }])
    expect(run(['S1'], ['a', 'off'])).toMatchObject([{ severity: 'error', sem: 'S2' }])
    expect(run(['S1', 'S2'], ['a', 'off'])).toEqual([])
    expect(run(['S1', 'S2'], ['a', 'b'])).toEqual([])
    expect(run([], ['a', 'b'])).toEqual([])
  })

  it('coreq: paired class missing', () => {
    const parts = {
      courses: [course('JROTC1', { coreq: 'PEIS1' }), course('PEIS1', { coreq: 'JROTC1' })],
      sections: [section('j', 'JROTC1', 1), section('p', 'PEIS1', 2)],
      students: [student('s1')]
    }
    expect(only(mini({ ...parts, enrolled: { s1: ['j'] } }), 'coreq')).toMatchObject([{ severity: 'error', course: 'PEIS1' }])
    expect(types(mini({ ...parts, enrolled: { s1: ['j', 'p'] } }))).toEqual([])
  })

  it('accommodation: one issue per accommodation that is not met', () => {
    const sections = [
      section('a', 'A', 0, { teacher: 'Ms. Ng' }),
      section('a2', 'A', 1, { teacher: 'Mr. Lee' }),
      section('b', 'B', 4, { lunch: 'B' }),
      section('c', 'C', 5)
    ]
    const state = mini({
      courses: [A, B, C],
      sections,
      students: [
        student('s1', {
          accommodations: [
            { type: 'blockUnavailable', block: 0 },
            { type: 'lunch', lunch: 'A' },
            { type: 'teacherAvoid', teacher: 'Ms. Ng' },
            { type: 'teacherRequired', course: 'A', teacher: 'Mr. Lee' },
            { type: 'pinSection', section: 'c' },
            { type: 'keepApart', student: 's2' }
          ]
        }),
        student('s2')
      ],
      enrolled: { s1: ['a', 'b'], s2: ['b'] }
    })
    const found = only(state, 'accommodation')
    expect(found).toHaveLength(6)
    expect(found.every((i) => i.severity === 'error')).toBe(true)
    expect(found[5].message).toBe('Shares B in block 4 with Lasts2, First, but they must be kept apart.')

    // Same accommodations, schedule that meets all of them.
    const ok = mini({
      courses: [A, B, C],
      sections: [...sections, section('b2', 'B', 4, { lunch: 'A' })],
      students: [student('s1', { accommodations: state.students.get('s1')!.accommodations }), student('s2')],
      enrolled: { s1: ['a2', 'b2', 'c'], s2: ['b'] }
    })
    expect(only(ok, 'accommodation')).toEqual([])
  })

  it('does not change state', () => {
    const state = mini({
      courses: [A, B],
      sections: [section('a', 'A', 1), section('b', 'B', 1)],
      students: [student('s1')],
      requests: { s1: ['A'] },
      enrolled: { s1: ['a', 'b'] }
    })
    const before = JSON.stringify([[...state.sched.get('s1')!], state.requests.get('s1'), state.students.get('s1')])
    checkStudent(state, 's1')
    expect(JSON.stringify([[...state.sched.get('s1')!], state.requests.get('s1'), state.students.get('s1')])).toBe(before)
  })
})

describe('overCapSections', () => {
  it('lists sections over their cap, worst first', () => {
    const state = mini({
      courses: [A, B],
      sections: [section('a', 'A', 1, { cap: 1 }), section('b', 'B', 2, { cap: 1 }), section('b2', 'B', 3, { cap: 5 })],
      students: [student('s1'), student('s2'), student('s3')],
      enrolled: { s1: ['a', 'b'], s2: ['a', 'b'], s3: ['b', 'b2'] }
    })
    expect(overCapSections(state).map((o) => [o.section.id, o.fill])).toEqual([
      ['b', 3],
      ['a', 2]
    ])
  })
})

describe('catalog 2026-27', () => {
  const catalog = catalogJson as Catalog
  const byCode = new Map(catalog.courses.map((c) => [c.code, c]))

  it('has unique course codes and titles', () => {
    expect(byCode.size).toBe(catalog.courses.length)
    expect(new Set(catalog.courses.map((c) => c.title)).size).toBe(catalog.courses.length)
  })

  it('only refers to real courses, and co-requisites point both ways', () => {
    for (const c of catalog.courses) {
      if (!c.coreq) continue
      expect(byCode.get(c.coreq)?.coreq, `${c.code} coreq`).toBe(c.code)
    }
    for (const group of catalog.required) {
      for (const code of group.anyOf.flat()) expect(byCode.has(code), `${group.label}: ${code}`).toBe(true)
    }
  })

  it('every required option is open to the grade that needs it', () => {
    for (const group of catalog.required) {
      for (const code of group.anyOf.flat()) {
        expect(byCode.get(code)!.grades, `${group.label}: ${code}`).toContain(group.grade)
      }
    }
  })

  it('has the 7th-off placeholder and at least one grade for every course', () => {
    expect(byCode.get(OFF7)?.placeholder).toBe(true)
    expect(catalog.courses.every((c) => c.grades.length > 0)).toBe(true)
  })
})
