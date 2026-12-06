// Shared data model. Every other file builds on these types; change them with care.

export type Sem = 'S1' | 'S2'
export type Term = Sem | 'Year'
export type Lunch = 'A' | 'B'
export type Grade = 9 | 10 | 11 | 12
export const BLOCKS = [0, 1, 2, 3, 4, 5, 6, 7] as const
export const SEMS: Sem[] = ['S1', 'S2']
export const LUNCH_BLOCK = 4

/** Placeholder course athletes take in block 7 ("Athletic Director"). Not a real class. */
export const OFF7 = 'ATHDIR'

export interface Course {
  code: string
  title: string
  /** UC A-G category; X = non A-G. */
  category: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'X'
  grades: Grade[]
  /** One-semester course (the * in the course offerings sheet). */
  semester: boolean
  /** Course code that must be scheduled alongside this one (JROTC 1 needs PE IS 1). */
  coreq?: string
  /** Groups levels of one subject (Chemistry / Chemistry Honors) to detect "wrong level". */
  family?: string
  /** Not a real class: does not count toward class load (the 7th-off placeholder). */
  placeholder?: boolean
}

/** A graduation requirement for one grade: satisfied when ALL codes of ANY one option are scheduled. */
export interface RequiredGroup {
  grade: Grade
  label: string
  anyOf: string[][]
}

export interface Catalog {
  year: string
  courses: Course[]
  required: RequiredGroup[]
}

export interface Section {
  id: string
  course: string
  teacher: string
  block: number
  term: Term
  room: string
  cap: number
  /** Only on block 4 sections. */
  lunch?: Lunch
}

export type Accommodation =
  | { type: 'blockUnavailable'; block: number }
  | { type: 'lunch'; lunch: Lunch }
  | { type: 'teacherAvoid'; teacher: string }
  | { type: 'teacherRequired'; course: string; teacher: string }
  | { type: 'pinSection'; section: string }
  | { type: 'keepApart'; student: string }

export interface Student {
  id: string
  last: string
  first: string
  grade: Grade
  counselor: string
  /** Semesters the student is on the athletic roster (allowed block 7 off). */
  athlete: Sem[]
  accommodations: Accommodation[]
  note?: string
}

/** Requests for one student are kept in priority order. Alternates are used only if a primary cannot be placed. */
export interface Request {
  student: string
  course: string
  alt?: boolean
}

export interface Enrollment {
  student: string
  section: string
}

export interface Settings {
  /** Fewest real classes per semester before a schedule is flagged, by grade. */
  minLoad: Record<Grade, number>
  counselors: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  minLoad: { 9: 6, 10: 6, 11: 6, 12: 5 },
  counselors: []
}

/** Everything an import produces. Written once; later edits live in per-counselor change files. */
export interface Snapshot {
  id: string
  created: string
  label: string
  catalog: Catalog
  sections: Section[]
  students: Student[]
  requests: Request[]
  enrollments: Enrollment[]
  settings: Settings
}

// ---- change log ----

export type OpBody =
  | { type: 'enroll'; student: string; section: string }
  | { type: 'drop'; student: string; section: string }
  | { type: 'setAccommodations'; student: string; accommodations: Accommodation[] }
  | { type: 'note'; student: string; note: string }

/** One line of a counselor's change file. */
export type Op = OpBody & { id: string; ts: string; by: string }

// ---- issues ----

export type IssueType =
  | 'conflict'
  | 'duplicate'
  | 'underload'
  | 'gap'
  | 'missingRequired'
  | 'gradeIneligible'
  | 'notScheduled'
  | 'notRequested'
  | 'wrongLevel'
  | 'lunch'
  | 'seventhOff'
  | 'semesterHole'
  | 'coreq'
  | 'accommodation'

export interface Issue {
  type: IssueType
  severity: 'error' | 'warn'
  /** One plain-English sentence a counselor can read aloud to a student. */
  message: string
  course?: string
  section?: string
  block?: number
  sem?: Sem
}

/** Short names for filters and charts. */
export const ISSUE_LABELS: Record<IssueType, string> = {
  conflict: 'Two classes in one block',
  duplicate: 'Same class twice',
  underload: 'Too few classes',
  gap: 'Empty block mid-day',
  missingRequired: 'Missing a required class',
  gradeIneligible: 'Class not open to this grade',
  notScheduled: 'Requested class missing',
  notRequested: 'Class not requested',
  wrongLevel: 'Wrong level',
  lunch: 'Lunch problem',
  seventhOff: '7th block off problem',
  semesterHole: 'Half-year hole',
  coreq: 'Missing paired class',
  accommodation: 'Accommodation not met'
}

// ---- solver results ----

/** A proposed set of changes for one student. */
export interface Fix {
  student: string
  drops: string[]
  adds: string[]
  /** Course codes that still could not be placed. */
  unplaced: string[]
  /** Issues the student would have after applying this fix. */
  issuesAfter: number
  /** Plain-English lines, e.g. "Move English 2 from block 3 to block 5". */
  summary: string[]
}

export interface DemandRow {
  course: string
  requested: number
  seats: number
  unplaced: number
}

export interface BuildResult {
  fixes: Fix[]
  students: number
  fullyPlaced: number
  demand: DemandRow[]
}
