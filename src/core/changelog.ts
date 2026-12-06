// In-memory state = snapshot + every counselor's change file replayed in time order.
import type { Course, Op, OpBody, Request, Section, Sem, Snapshot, Student, Term } from './model'

export interface State {
  snap: Snapshot
  courses: Map<string, Course>
  sections: Map<string, Section>
  sectionsByCourse: Map<string, Section[]>
  /** Copies of the snapshot students, so accommodation and note changes do not touch the snapshot. */
  students: Map<string, Student>
  requests: Map<string, Request[]>
  /** student id -> section ids */
  sched: Map<string, Set<string>>
  /** section id -> student ids (only students this user is allowed to see) */
  roster: Map<string, Set<string>>
  /** section id -> seats taken by other counselors' students, who are counted but never named here */
  otherFill: Map<string, number>
}

export function buildState(snap: Snapshot, ops: Op[] = []): State {
  const state: State = {
    snap,
    courses: new Map(snap.catalog.courses.map((c) => [c.code, c])),
    sections: new Map(snap.sections.map((s) => [s.id, s])),
    sectionsByCourse: new Map(),
    students: new Map(snap.students.map((s) => [s.id, { ...s, accommodations: [...s.accommodations] }])),
    requests: new Map(),
    sched: new Map(snap.students.map((s) => [s.id, new Set<string>()])),
    roster: new Map(snap.sections.map((s) => [s.id, new Set<string>()])),
    otherFill: new Map()
  }
  for (const s of snap.sections) {
    const list = state.sectionsByCourse.get(s.course)
    if (list) list.push(s)
    else state.sectionsByCourse.set(s.course, [s])
  }
  for (const r of snap.requests) {
    const list = state.requests.get(r.student)
    if (list) list.push(r)
    else state.requests.set(r.student, [r])
  }
  for (const e of snap.enrollments) applyOp(state, { type: 'enroll', ...e })
  // Sorting by time then id makes the result the same no matter which file is read first.
  const ordered = [...ops].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.id < b.id ? -1 : 1))
  for (const op of ordered) applyOp(state, op)
  return state
}

/** Applies one change. Changes that point at a student or section that no longer exists are ignored. */
export function applyOp(state: State, op: OpBody): void {
  const student = state.students.get(op.student)
  if (!student) return
  switch (op.type) {
    case 'enroll':
      if (!state.sections.has(op.section)) return
      state.sched.get(op.student)!.add(op.section)
      state.roster.get(op.section)!.add(op.student)
      return
    case 'drop':
      state.sched.get(op.student)!.delete(op.section)
      state.roster.get(op.section)?.delete(op.student)
      return
    case 'setAccommodations':
      student.accommodations = op.accommodations
      return
    case 'note':
      student.note = op.note
      return
  }
}

/** The change that undoes `op`. Call it BEFORE applying `op`. */
export function invertOp(state: State, op: OpBody): OpBody {
  const student = state.students.get(op.student)
  switch (op.type) {
    case 'enroll':
      return { type: 'drop', student: op.student, section: op.section }
    case 'drop':
      return { type: 'enroll', student: op.student, section: op.section }
    case 'setAccommodations':
      return { type: 'setAccommodations', student: op.student, accommodations: student?.accommodations ?? [] }
    case 'note':
      return { type: 'note', student: op.student, note: student?.note ?? '' }
  }
}

export function stampOp(body: OpBody, by: string): Op {
  return { ...body, id: crypto.randomUUID(), ts: new Date().toISOString(), by }
}

export function parseChangeFile(text: string): Op[] {
  const ops: Op[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      ops.push(JSON.parse(line))
    } catch {
      // A half-written last line (sync caught mid-append) is skipped and picked up on the next read.
    }
  }
  return ops
}

// ---- helpers used by rules, solver and screens ----

export function semsOf(term: Term): Sem[] {
  return term === 'Year' ? ['S1', 'S2'] : [term]
}

/** Time slots a section occupies, as "block:sem" keys. */
export function slotsOf(section: Section): string[] {
  return semsOf(section.term).map((sem) => `${section.block}:${sem}`)
}

export function sectionsOf(state: State, studentId: string): Section[] {
  const ids = state.sched.get(studentId)
  if (!ids) return []
  return [...ids].map((id) => state.sections.get(id)!).sort((a, b) => a.block - b.block || a.term.localeCompare(b.term))
}

export function fillOf(state: State, sectionId: string): number {
  return (state.roster.get(sectionId)?.size ?? 0) + (state.otherFill.get(sectionId) ?? 0)
}

export function courseTitle(state: State, code: string): string {
  return state.courses.get(code)?.title ?? code
}

export function studentName(s: Student): string {
  return `${s.last}, ${s.first}`
}
