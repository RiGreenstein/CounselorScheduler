// Rules checker: a student's schedule in, a list of plain-English issues out. Pure; never changes state.
import { courseTitle, sectionsOf, semsOf, studentName, type State } from './changelog'
import { LUNCH_BLOCK, OFF7, SEMS, type Issue, type Section, type Sem } from './model'

const semName = (sem: Sem) => (sem === 'S1' ? 'semester 1' : 'semester 2')
const otherSem = (sem: Sem): Sem => (sem === 'S1' ? 'S2' : 'S1')
const classCount = (n: number) => (n === 0 ? 'No classes' : n === 1 ? 'Only 1 class' : `Only ${n} classes`)

/** Every problem with one student's schedule. Section over-cap is NOT reported here (see overCapSections). */
export function checkStudent(state: State, studentId: string): Issue[] {
  const student = state.students.get(studentId)
  if (!student) return []
  const secs = sectionsOf(state, studentId)
  const issues: Issue[] = []
  const title = (code: string) => courseTitle(state, code)
  const isReal = (s: Section) => !state.courses.get(s.course)?.placeholder
  const where = (s: Section) => `${title(s.course)} in block ${s.block}`
  const scheduled = new Set<string>()
  const occupied: Record<Sem, Set<number>> = { S1: new Set(), S2: new Set() }
  const load: Record<Sem, number> = { S1: 0, S2: 0 }
  for (const s of secs) {
    scheduled.add(s.course)
    for (const sem of semsOf(s.term)) {
      occupied[sem].add(s.block)
      if (isReal(s)) load[sem]++
    }
  }

  // conflict, duplicate
  const dupes = new Set<string>()
  for (let i = 0; i < secs.length; i++) {
    for (let j = i + 1; j < secs.length; j++) {
      const a = secs[i]
      const b = secs[j]
      if (a.block === b.block && (a.term === b.term || a.term === 'Year' || b.term === 'Year')) {
        const sem = a.term !== 'Year' ? a.term : b.term !== 'Year' ? b.term : undefined
        issues.push({
          type: 'conflict',
          severity: 'error',
          message: `${title(a.course)} and ${title(b.course)} are both in block ${a.block}${sem ? ' in ' + semName(sem) : ''}.`,
          course: b.course,
          section: b.id,
          block: a.block,
          sem
        })
      }
      // Placeholders are skipped: an athlete may hold one 7th-off section per semester.
      if (a.course === b.course && isReal(a) && !dupes.has(a.course)) {
        dupes.add(a.course)
        issues.push({
          type: 'duplicate',
          severity: 'error',
          message: `${title(a.course)} is on the schedule twice (block ${a.block} and block ${b.block}).`,
          course: a.course,
          section: b.id,
          block: b.block
        })
      }
    }
  }

  // underload
  const min = state.snap.settings.minLoad[student.grade] ?? 0
  const short = SEMS.filter((sem) => load[sem] < min)
  if (short.length === 2) {
    issues.push({
      type: 'underload',
      severity: 'error',
      message:
        load.S1 === load.S2
          ? `${classCount(load.S1)} all year; grade ${student.grade} needs at least ${min}.`
          : `${classCount(load.S1)} in semester 1 and ${load.S2} in semester 2; grade ${student.grade} needs at least ${min} each semester.`
    })
  } else if (short.length === 1) {
    issues.push({
      type: 'underload',
      severity: 'error',
      message: `${classCount(load[short[0]])} in ${semName(short[0])}; grade ${student.grade} needs at least ${min}.`,
      sem: short[0]
    })
  }

  // semesterHole, then gap (a slot reported as a hole is not also reported as a gap)
  const holes = new Set<string>()
  for (const s of secs) {
    if (s.term === 'Year' || !isReal(s)) continue
    const sem = otherSem(s.term)
    const key = `${s.block}:${sem}`
    if (occupied[sem].has(s.block) || holes.has(key)) continue
    holes.add(key)
    issues.push({
      type: 'semesterHole',
      severity: 'warn',
      message: `${title(s.course)} is only in ${semName(s.term)}, so block ${s.block} is empty in ${semName(sem)}.`,
      course: s.course,
      section: s.id,
      block: s.block,
      sem
    })
  }
  const gaps = new Map<number, Sem[]>()
  for (const sem of SEMS) {
    if (!occupied[sem].size) continue
    const first = Math.min(...occupied[sem])
    const last = Math.max(...occupied[sem])
    const empty: number[] = []
    for (let b = first + 1; b < last; b++) if (!occupied[sem].has(b) && !holes.has(`${b}:${sem}`)) empty.push(b)
    // One free block mid-day is normal for a student with six classes; two or more is worth a look.
    if (empty.length < 2) continue
    for (const b of empty) {
      const sems = gaps.get(b)
      if (sems) sems.push(sem)
      else gaps.set(b, [sem])
    }
  }
  for (const block of [...gaps.keys()].sort((a, b) => a - b)) {
    const sems = gaps.get(block)!
    issues.push({
      type: 'gap',
      severity: 'warn',
      message: `Block ${block} is empty ${sems.length === 2 ? 'all year' : 'in ' + semName(sems[0])}, between other classes.`,
      block,
      sem: sems.length === 1 ? sems[0] : undefined
    })
  }

  // missingRequired
  const requests = state.requests.get(studentId) ?? []
  for (const group of state.snap.catalog.required) {
    if (group.grade !== student.grade) continue
    if (group.anyOf.some((option) => option.every((code) => scheduled.has(code)))) continue
    // If they asked for it and it is missing, "requested class missing" already says so: one line per cause.
    if (group.anyOf.some((option) => option.some((code) => requests.some((r) => !r.alt && r.course === code && !scheduled.has(code))))) continue
    issues.push({
      type: 'missingRequired',
      severity: 'error',
      message: `Missing a class required in grade ${student.grade}: ${group.label}.`,
      course: group.anyOf[0]?.[0]
    })
  }

  // requests: wrongLevel, notScheduled, notRequested
  const requested = new Set(requests.map((r) => r.course))
  const excused = new Set<string>()
  for (const r of requests) {
    if (r.alt || scheduled.has(r.course)) continue
    const family = state.courses.get(r.course)?.family
    const got = family
      ? secs.find((s) => state.courses.get(s.course)?.family === family && !requested.has(s.course) && !excused.has(s.course))
      : undefined
    if (got) {
      excused.add(got.course)
      issues.push({
        type: 'wrongLevel',
        severity: 'error',
        message: `Requested ${title(r.course)} but is scheduled in ${title(got.course)}.`,
        course: r.course,
        section: got.id,
        block: got.block
      })
    } else {
      issues.push({
        type: 'notScheduled',
        severity: 'error',
        message: `Requested ${title(r.course)}, but it is not on the schedule.`,
        course: r.course
      })
    }
  }
  const flagged = new Set<string>()

  for (const s of secs) {
    const course = state.courses.get(s.course)
    const real = !course?.placeholder

    if (requests.length && real && !requested.has(s.course) && !excused.has(s.course) && !flagged.has(s.course)) {
      flagged.add(s.course)
      issues.push({
        type: 'notRequested',
        severity: 'warn',
        message: `${where(s)} was not requested.`,
        course: s.course,
        section: s.id,
        block: s.block
      })
    }

    if (course && real && !course.grades.includes(student.grade)) {
      issues.push({
        type: 'gradeIneligible',
        severity: 'warn',
        message: `${course.title} is not open to ${student.grade}th graders.`,
        course: s.course,
        section: s.id,
        block: s.block
      })
    }

    if (real && s.block === LUNCH_BLOCK && !s.lunch) {
      issues.push({
        type: 'lunch',
        severity: 'error',
        message: `${where(s)} has no A or B lunch assigned.`,
        course: s.course,
        section: s.id,
        block: s.block
      })
    }

    if (course?.coreq && !scheduled.has(course.coreq)) {
      issues.push({
        type: 'coreq',
        severity: 'error',
        message: `${course.title} must be taken with ${title(course.coreq)}, which is not on the schedule.`,
        course: course.coreq,
        section: s.id
      })
    }

    // seventhOff
    if (s.course === OFF7) {
      const bad = semsOf(s.term).filter((sem) => !student.athlete.includes(sem))
      if (bad.length) {
        issues.push({
          type: 'seventhOff',
          severity: 'error',
          message: `Has 7th block off${bad.length === 1 ? ' in ' + semName(bad[0]) : ''} but is not on the athletic roster${bad.length === 1 ? ' that semester' : ''}.`,
          section: s.id,
          block: s.block,
          sem: bad.length === 1 ? bad[0] : undefined
        })
      }
    }
    // 7th off is optional: an athlete who asked for it and did not get it shows up as notScheduled.
  }

  // accommodation: one issue per accommodation that is not met
  for (const acc of student.accommodations) {
    let message: string | undefined
    let hit: Section | undefined
    switch (acc.type) {
      case 'blockUnavailable':
        hit = secs.find((s) => s.block === acc.block && isReal(s))
        if (hit) message = `Has ${where(hit)}, but an accommodation says no classes in block ${acc.block}.`
        break
      case 'lunch':
        hit = secs.find((s) => s.block === LUNCH_BLOCK && s.lunch && s.lunch !== acc.lunch)
        if (hit) message = `An accommodation requires ${acc.lunch} lunch, but ${where(hit)} has ${hit.lunch} lunch.`
        break
      case 'teacherAvoid':
        hit = secs.find((s) => s.teacher === acc.teacher)
        if (hit) message = `An accommodation says to avoid ${acc.teacher}, who teaches ${where(hit)}.`
        break
      case 'teacherRequired': {
        const mine = secs.filter((s) => s.course === acc.course)
        if (mine.length && !mine.some((s) => s.teacher === acc.teacher)) {
          hit = mine[0]
          message = `An accommodation requires ${title(acc.course)} with ${acc.teacher}, but it is scheduled with ${hit.teacher}.`
        }
        break
      }
      case 'pinSection': {
        if (state.sched.get(studentId)?.has(acc.section)) break
        const pinned = state.sections.get(acc.section)
        message = pinned
          ? `An accommodation requires ${where(pinned)} with ${pinned.teacher}, which is not on the schedule.`
          : `An accommodation requires section ${acc.section}, which no longer exists.`
        hit = pinned
        break
      }
      case 'keepApart': {
        const theirs = state.sched.get(acc.student)
        hit = theirs && secs.find((s) => theirs.has(s.id) && isReal(s))
        if (hit) {
          const other = state.students.get(acc.student)
          message = `Shares ${where(hit)} with ${other ? studentName(other) : acc.student}, but they must be kept apart.`
        }
        break
      }
    }
    if (message) {
      issues.push({ type: 'accommodation', severity: 'error', message, course: hit?.course, section: hit?.id, block: hit?.block })
    }
  }

  return issues
}

/** checkStudent for everyone. Students with no issues map to an empty array. */
export function checkAll(state: State): Map<string, Issue[]> {
  const out = new Map<string, Issue[]>()
  for (const id of state.students.keys()) out.set(id, checkStudent(state, id))
  return out
}

/** Sections holding more students than their seat cap, worst first. */
export function overCapSections(state: State): { section: Section; fill: number }[] {
  const out: { section: Section; fill: number }[] = []
  for (const [id, roster] of state.roster) {
    const section = state.sections.get(id)
    if (section && roster.size > section.cap) out.push({ section, fill: roster.size })
  }
  return out.sort((a, b) => b.fill - b.section.cap - (a.fill - a.section.cap))
}
