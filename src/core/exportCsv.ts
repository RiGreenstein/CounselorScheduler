// CSV export: change list for Synergy, problem list, and the school data in the same shape import reads. Pure; no DOM.
import Papa from 'papaparse'
import { courseTitle, studentName, type State } from './changelog'
import { FIELDS, IMPORT_KINDS, type ImportKind } from './importCsv'
import { ISSUE_LABELS, type Issue, type Op, type Snapshot } from './model'

const csv = (fields: string[], data: unknown[][]): string => Papa.unparse({ fields, data })
const headers = (kind: ImportKind): string[] => FIELDS[kind].map((f) => f.label)

export interface ChangeRow {
  student: string
  action: 'DROP' | 'ADD'
  section: string
}

/**
 * Every difference between the imported schedules and the schedules now: what has to be keyed into Synergy.
 * With `ops` and `by`, only students that counselor changed.
 */
export function changeRows(state: State, ops?: Op[], by?: string): ChangeRow[] {
  const only = ops && by !== undefined ? new Set(ops.filter((o) => o.by === by).map((o) => o.student)) : null
  const before = new Map<string, Set<string>>()
  for (const e of state.snap.enrollments) {
    const set = before.get(e.student)
    if (set) set.add(e.section)
    else before.set(e.student, new Set([e.section]))
  }
  const rows: ChangeRow[] = []
  const students = [...state.students.values()].sort((a, b) => studentName(a).localeCompare(studentName(b)) || a.id.localeCompare(b.id))
  for (const st of students) {
    if (only && !only.has(st.id)) continue
    const was = before.get(st.id) ?? new Set<string>()
    const now = state.sched.get(st.id) ?? new Set<string>()
    for (const section of was) if (!now.has(section)) rows.push({ student: st.id, action: 'DROP', section })
    for (const section of now) if (!was.has(section)) rows.push({ student: st.id, action: 'ADD', section })
  }
  return rows
}

export function changeListCsv(state: State, ops?: Op[], by?: string): string {
  return csv(
    ['Student ID', 'Student name', 'Grade', 'Counselor', 'Action', 'Course code', 'Course title', 'Class ID', 'Block', 'Term', 'Teacher'],
    changeRows(state, ops, by).map((r) => {
      const st = state.students.get(r.student)!
      const s = state.sections.get(r.section)
      return [st.id, studentName(st), st.grade, st.counselor, r.action, s?.course ?? '', s ? courseTitle(state, s.course) : '', r.section, s?.block ?? '', s?.term ?? '', s?.teacher ?? '']
    })
  )
}

export function problemListCsv(state: State, issues: Map<string, Issue[]>, studentIds: string[]): string {
  const rows: unknown[][] = []
  const students = studentIds.map((id) => state.students.get(id)!).filter(Boolean)
  students.sort((a, b) => studentName(a).localeCompare(studentName(b)) || a.id.localeCompare(b.id))
  for (const st of students) {
    for (const i of issues.get(st.id) ?? []) {
      rows.push([st.id, studentName(st), st.grade, st.counselor, i.severity === 'error' ? 'Problem' : 'To check', ISSUE_LABELS[i.type], i.message])
    }
  }
  return csv(['Student ID', 'Student name', 'Grade', 'Counselor', 'Status', 'Kind', 'Details'], rows)
}

export interface CsvFile {
  kind: ImportKind
  name: string
  text: string
}

function files(rows: Record<ImportKind, unknown[][]>): CsvFile[] {
  return IMPORT_KINDS.map(({ kind, file }) => ({ kind, name: file, text: csv(headers(kind), rows[kind]) }))
}

/** The school data as the five files Import reads. Accommodations are not included (they live in change files). */
export function snapshotToCsv(snap: Snapshot): CsvFile[] {
  const title = new Map(snap.catalog.courses.map((c) => [c.code, c.title]))
  return files({
    students: snap.students.map((s) => [s.id, s.last, s.first, s.grade, s.counselor, s.athlete.join(' '), s.note ?? '']),
    sections: snap.sections.map((s) => [s.id, s.course, title.get(s.course) ?? s.course, s.teacher, s.block, s.term, s.room, s.cap, s.lunch ?? '']),
    schedules: snap.enrollments.map((e) => [e.student, e.section]),
    requests: snap.requests.map((r) => [r.student, r.course, r.alt ? 'yes' : '']),
    athletes: snap.students.flatMap((s) => s.athlete.map((sem) => [s.id, sem]))
  })
}

/** Blank files with the right headers and two made-up example rows each. */
export function templates(): CsvFile[] {
  return files({
    students: [
      ['300001', 'Garcia', 'Maya', 9, 'Ms. Alvarez', '', ''],
      ['300002', 'Nguyen', 'Leo', 11, 'Mr. Chow', 'S1 S2', '504 plan: late start, no block 1.']
    ],
    sections: [
      ['ENG1-1', 'ENG1', 'English 1', 'Lee, A.', 4, 'Year', '214', 32, 'A'],
      ['HEALTH-2', 'HEALTH', 'Health', 'Patel, R.', 2, 'S2', '118', 32, '']
    ],
    schedules: [
      ['300001', 'ENG1-1'],
      ['300001', 'HEALTH-2']
    ],
    requests: [
      ['300001', 'ENG1', ''],
      ['300001', 'ART1', 'yes']
    ],
    athletes: [
      ['300002', 'S1'],
      ['300002', 'S2']
    ]
  })
}
