// CSV import: file text -> rows -> typed records -> Snapshot. Pure; no DOM.
// Real Synergy column names are unknown, so columns are matched by likely names and the user can correct the match.
import Papa from 'papaparse'
import {
  DEFAULT_SETTINGS,
  type Catalog,
  type Course,
  type Enrollment,
  type Grade,
  type Lunch,
  type Request,
  type Section,
  type Sem,
  type Snapshot,
  type Student,
  type Term
} from './model'

export type ImportKind = 'students' | 'sections' | 'schedules' | 'requests' | 'athletes'

export const IMPORT_KINDS: { kind: ImportKind; label: string; file: string; required: boolean; what: string }[] = [
  { kind: 'students', label: 'Students', file: 'students.csv', required: true, what: 'One row per student, with grade and counselor.' },
  { kind: 'sections', label: 'Classes', file: 'sections.csv', required: true, what: 'The master schedule: one row per class, with teacher, block, term and seats.' },
  { kind: 'schedules', label: 'Schedules', file: 'schedules.csv', required: true, what: 'One row per student per class they are in now.' },
  { kind: 'requests', label: 'Course requests', file: 'requests.csv', required: false, what: 'One row per student per course they asked for. Without it the app cannot spot missing or unrequested classes.' },
  { kind: 'athletes', label: 'Athletic roster', file: 'athletes.csv', required: false, what: 'Students allowed 7th block off, and in which semester.' }
]

export interface FieldDef {
  key: string
  /** Column header used in exports and templates. */
  label: string
  required: boolean
  /** Other headers that probably mean the same thing. */
  names: string[]
}

const f = (key: string, label: string, required: boolean, ...names: string[]): FieldDef => ({ key, label, required, names })

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  students: [
    f('id', 'Student ID', true, 'id', 'student number', 'perm id', 'sis number', 'student'),
    f('last', 'Last name', true, 'last', 'surname', 'family name', 'student name', 'name'),
    f('first', 'First name', false, 'first', 'given name'),
    f('grade', 'Grade', true, 'grade level', 'gr', 'year'),
    f('counselor', 'Counselor', true, 'counselor name', 'school counselor', 'advisor'),
    f('athlete', 'Athlete semesters', false, 'athlete', 'athletics', 'sport semesters'),
    f('note', 'Note', false, 'notes', 'comment', 'comments')
  ],
  sections: [
    f('id', 'Class ID', true, 'section id', 'section', 'section number', 'class', 'class number', 'id'),
    f('course', 'Course code', true, 'course id', 'course number', 'course', 'crs'),
    f('title', 'Course title', false, 'course name', 'title', 'description', 'course description'),
    f('teacher', 'Teacher', true, 'teacher name', 'staff', 'staff name', 'instructor'),
    f('block', 'Block', true, 'period', 'per', 'blk'),
    f('term', 'Term', true, 'semester', 'sem', 'term code', 'duration'),
    f('room', 'Room', false, 'room number', 'rm', 'location'),
    f('cap', 'Seats', true, 'capacity', 'cap', 'max', 'max students', 'seat limit', 'max enrollment'),
    f('lunch', 'Lunch', false, 'lunch period', 'a/b lunch')
  ],
  schedules: [
    f('student', 'Student ID', true, 'id', 'student number', 'perm id', 'sis number', 'student'),
    f('section', 'Class ID', true, 'section id', 'section', 'section number', 'class', 'class number')
  ],
  requests: [
    f('student', 'Student ID', true, 'id', 'student number', 'perm id', 'sis number', 'student'),
    f('course', 'Course code', true, 'course id', 'course number', 'course', 'crs'),
    f('alt', 'Alternate', false, 'alt', 'is alternate', 'alternate request')
  ],
  athletes: [
    f('student', 'Student ID', true, 'id', 'student number', 'perm id', 'sis number', 'student'),
    f('sem', 'Semester', false, 'sem', 'term', 'season', 'semesters')
  ]
}

export interface StudentRow extends Omit<Student, 'accommodations'> {}
export interface SectionRow extends Section {
  title: string
}
export interface AthleteRow {
  student: string
  sems: Sem[]
}
export interface Records {
  students: StudentRow
  sections: SectionRow
  schedules: Enrollment
  requests: Request
  athletes: AthleteRow
}

export interface Parsed {
  headers: string[]
  rows: Record<string, string>[]
}
/** field key -> column header ('' when no column is chosen) */
export type Mapping = Record<string, string>

export function parseCsv(text: string): Parsed {
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: 'greedy' })
  return { headers: (res.meta.fields ?? []).filter((h) => h.trim()), rows: res.data }
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Best guess at which column holds each field. Exact label first, then likely names; each column is used once. */
export function guessMapping(kind: ImportKind, headers: string[]): Mapping {
  const used = new Set<string>()
  const mapping: Mapping = {}
  const take = (field: FieldDef, pass: 0 | 1): void => {
    if (mapping[field.key]) return
    const wanted = pass === 0 ? [norm(field.label)] : field.names.map(norm)
    for (const want of wanted) {
      const hit = headers.find((h) => !used.has(h) && norm(h) === want)
      if (hit) {
        used.add(hit)
        mapping[field.key] = hit
        return
      }
    }
  }
  for (const pass of [0, 1] as const) for (const field of FIELDS[kind]) take(field, pass)
  for (const field of FIELDS[kind]) mapping[field.key] ??= ''
  return mapping
}

function parseSems(value: string): Sem[] | null {
  const v = norm(value)
  if (!v) return []
  if (['both', 'year', 'fy', 'yr', 'y', 'fullyear', 'all', 'yes', 'true', '12', 's1s2', 's2s1'].includes(v)) return ['S1', 'S2']
  const term = parseTerm(value)
  if (term === 'S1' || term === 'S2') return [term]
  const parts = value.split(/[\s,;/&+]+/).filter(Boolean).map(parseTerm)
  if (parts.length && parts.every((p) => p === 'S1' || p === 'S2')) return [...new Set(parts as Sem[])].sort()
  return null
}

function parseTerm(value: string): Term | null {
  const v = norm(value)
  if (['year', 'fy', 'yr', 'y', 'fullyear', 'all', 'yearlong'].includes(v)) return 'Year'
  if (['s1', '1', 'sem1', 'semester1', 'fall', 'f'].includes(v)) return 'S1'
  if (['s2', '2', 'sem2', 'semester2', 'spring'].includes(v)) return 'S2'
  return null
}

const whole = (value: string): number => (/^\s*\d+\s*$/.test(value) ? parseInt(value, 10) : NaN)

/** Turns rows into typed records. Rows with a problem are skipped and explained in `errors`; never throws. */
export function mapRows<K extends ImportKind>(kind: K, rows: Record<string, string>[], mapping: Mapping): { records: Records[K][]; errors: string[] }
export function mapRows(kind: ImportKind, rows: Record<string, string>[], mapping: Mapping): { records: unknown[]; errors: string[] } {
  const errors: string[] = []
  const missing = FIELDS[kind].filter((fd) => fd.required && !mapping[fd.key])
  if (missing.length) return { records: [], errors: missing.map((fd) => `No column chosen for "${fd.label}".`) }

  const records: unknown[] = []
  const seen = new Set<string>()
  rows.forEach((row, i) => {
    const n = i + 2 // row 1 is the header
    const get = (key: string): string => (mapping[key] ? (row[mapping[key]] ?? '').trim() : '')
    const fail = (why: string): void => void errors.push(`Row ${n}: ${why}`)
    const blank = FIELDS[kind].find((fd) => fd.required && !get(fd.key))
    if (blank) return fail(`"${blank.label}" is empty.`)

    if (kind === 'students') {
      const id = get('id')
      if (seen.has(id)) return fail(`student ID ${id} appears more than once.`)
      const grade = whole(get('grade'))
      if (!(grade >= 9 && grade <= 12)) return fail(`grade '${get('grade')}' is not 9-12.`)
      const athlete = parseSems(get('athlete'))
      if (!athlete) return fail(`athlete semesters '${get('athlete')}' is not S1, S2 or both.`)
      let last = get('last')
      let first = get('first')
      // A single "Last, First" name column.
      if (!first && last.includes(',')) [last, first] = last.split(',', 2).map((p) => p.trim())
      seen.add(id)
      const note = get('note')
      records.push({ id, last, first, grade: grade as Grade, counselor: get('counselor'), athlete, ...(note ? { note } : {}) } satisfies StudentRow)
    } else if (kind === 'sections') {
      const id = get('id')
      if (seen.has(id)) return fail(`class ID ${id} appears more than once.`)
      const block = whole(get('block'))
      if (!(block >= 0 && block <= 7)) return fail(`block '${get('block')}' is not 0-7.`)
      const term = parseTerm(get('term'))
      if (!term) return fail(`term '${get('term')}' is not Year, S1 or S2.`)
      const cap = whole(get('cap'))
      if (Number.isNaN(cap)) return fail(`seats '${get('cap')}' is not a whole number.`)
      const lunch = get('lunch').toUpperCase()
      if (lunch && lunch !== 'A' && lunch !== 'B') return fail(`lunch '${get('lunch')}' is not A or B.`)
      seen.add(id)
      records.push({
        id,
        course: get('course'),
        title: get('title') || get('course'),
        teacher: get('teacher'),
        block,
        term,
        room: get('room'),
        cap,
        ...(lunch ? { lunch: lunch as Lunch } : {})
      } satisfies SectionRow)
    } else if (kind === 'schedules') {
      records.push({ student: get('student'), section: get('section') } satisfies Enrollment)
    } else if (kind === 'requests') {
      const alt = ['y', 'yes', 'true', '1', 'alt', 'alternate', 'x'].includes(norm(get('alt')))
      records.push({ student: get('student'), course: get('course'), ...(alt ? { alt } : {}) } satisfies Request)
    } else {
      const sems = parseSems(get('sem'))
      if (!sems) return fail(`semester '${get('sem')}' is not S1, S2 or both.`)
      records.push({ student: get('student'), sems: sems.length ? sems : ['S1', 'S2'] } satisfies AthleteRow)
    }
  })
  return { records, errors }
}

export interface ImportFiles {
  students: StudentRow[]
  sections: SectionRow[]
  schedules: Enrollment[]
  requests?: Request[]
  athletes?: AthleteRow[]
}

/** Assembles a fresh Snapshot. Anything dropped or guessed is counted in `warnings`, in plain English. */
export function buildSnapshot(files: ImportFiles, catalog: Catalog, label: string): { snapshot: Snapshot; warnings: string[] } {
  const warnings: string[] = []
  const count = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

  // Courses the catalog does not know are added as plain courses so nothing is lost.
  const courses = new Map<string, Course>(catalog.courses.map((c) => [c.code, c]))
  const added: string[] = []
  const addCourse = (code: string, title: string, semester: boolean): void => {
    if (courses.has(code)) return
    courses.set(code, { code, title, category: 'X', grades: [9, 10, 11, 12], semester })
    added.push(code)
  }
  for (const s of files.sections) {
    addCourse(s.course, s.title, files.sections.every((o) => o.course !== s.course || o.term !== 'Year'))
  }
  for (const r of files.requests ?? []) addCourse(r.course, r.course, false)
  if (added.length) {
    warnings.push(
      `${count(added.length, 'course code is', 'course codes are')} not in the ${catalog.year} course list, so grade and requirement rules do not apply to them: ${added.slice(0, 8).join(', ')}${added.length > 8 ? ', and more' : ''}.`
    )
  }

  const roster = new Map<string, Set<Sem>>()
  for (const a of files.athletes ?? []) {
    const set = roster.get(a.student) ?? new Set<Sem>()
    a.sems.forEach((s) => set.add(s))
    roster.set(a.student, set)
  }
  const students: Student[] = files.students.map((s) => ({
    ...s,
    athlete: [...new Set([...s.athlete, ...(roster.get(s.id) ?? [])])].sort(),
    accommodations: []
  }))
  const studentIds = new Set(students.map((s) => s.id))
  const offRoster = [...roster.keys()].filter((id) => !studentIds.has(id)).length
  if (offRoster) warnings.push(`${count(offRoster, 'student', 'students')} on the athletic roster ${offRoster === 1 ? 'is' : 'are'} not in the student file and ${offRoster === 1 ? 'was' : 'were'} skipped.`)

  const sections: Section[] = files.sections.map(({ title: _title, ...s }) => s)
  const sectionIds = new Set(sections.map((s) => s.id))

  const seen = new Set<string>()
  let dropped = 0
  const enrollments = files.schedules.filter((e) => {
    const key = `${e.student}\u0000${e.section}`
    if (!studentIds.has(e.student) || !sectionIds.has(e.section)) return dropped++, false
    if (seen.has(key)) return false
    return seen.add(key), true
  })
  if (dropped) warnings.push(`${count(dropped, 'schedule row names', 'schedule rows name')} a student or class that is not in the other files and ${dropped === 1 ? 'was' : 'were'} skipped.`)

  const requests = (files.requests ?? []).filter((r) => studentIds.has(r.student))
  const lost = (files.requests?.length ?? 0) - requests.length
  if (lost) warnings.push(`${count(lost, 'course request is', 'course requests are')} for a student who is not in the student file and ${lost === 1 ? 'was' : 'were'} skipped.`)
  if (!files.requests?.length) warnings.push('No course requests were imported, so missing and unrequested classes cannot be detected.')

  const created = new Date().toISOString()
  return {
    snapshot: {
      id: `import-${Date.now().toString(36)}`,
      created,
      label,
      catalog: { ...catalog, courses: [...courses.values()] },
      sections,
      students,
      requests,
      enrollments,
      settings: { ...DEFAULT_SETTINGS, counselors: [...new Set(students.map((s) => s.counselor))].sort() }
    },
    warnings
  }
}
