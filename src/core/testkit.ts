// Tiny builders for tests. Not used by the app.
import { buildState, type State } from './changelog'
import { DEFAULT_SETTINGS, type Course, type Section, type Snapshot, type Student } from './model'

export function course(code: string, over: Partial<Course> = {}): Course {
  return { code, title: code, category: 'G', grades: [9, 10, 11, 12], semester: false, ...over }
}

/** section('ENG1-1', 'ENG1', 3) -> year-long section of ENG1 in block 3 with 30 seats. */
export function section(id: string, courseCode: string, block: number, over: Partial<Section> = {}): Section {
  return { id, course: courseCode, teacher: 'T ' + id, block, term: 'Year', room: '100', cap: 30, ...over }
}

export function student(id: string, over: Partial<Student> = {}): Student {
  return { id, last: 'Last' + id, first: 'First', grade: 9, counselor: 'C1', athlete: [], accommodations: [], ...over }
}

export function mini(parts: {
  courses: Course[]
  sections: Section[]
  students: Student[]
  /** student id -> requested course codes */
  requests?: Record<string, string[]>
  /** student id -> section ids */
  enrolled?: Record<string, string[]>
  required?: Snapshot['catalog']['required']
  minLoad?: number
}): State {
  const min = parts.minLoad ?? 0
  const snap: Snapshot = {
    id: 'test',
    created: '2026-01-01T00:00:00Z',
    label: 'test',
    catalog: { year: 'test', courses: parts.courses, required: parts.required ?? [] },
    sections: parts.sections,
    students: parts.students,
    requests: Object.entries(parts.requests ?? {}).flatMap(([s, cs]) => cs.map((c) => ({ student: s, course: c }))),
    enrollments: Object.entries(parts.enrolled ?? {}).flatMap(([s, ids]) => ids.map((id) => ({ student: s, section: id }))),
    settings: { ...DEFAULT_SETTINGS, minLoad: { 9: min, 10: min, 11: min, 12: min } }
  }
  return buildState(snap)
}
