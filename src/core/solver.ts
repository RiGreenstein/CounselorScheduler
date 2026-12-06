// Solver: one per-student search serves both one-click fixes and bulk building.
import { applyOp, courseTitle, fillOf, semsOf, type State } from './changelog'
import { LUNCH_BLOCK, OFF7, type BuildResult, type DemandRow, type Fix, type Lunch, type OpBody, type Section, type Student } from './model'
import { checkStudent } from './rules'

// Cost weights, lower is better. Each level outweighs everything below it.
const UNPLACED = 10000
const CHANGE = 100
const SHAPE = 10

// A schedule's occupied slots as a 16-bit mask: bit = block * 2 + semester.
const bit = (block: number, sem: number): number => 1 << (block * 2 + sem)
function bitsOf(s: Section): number {
  return (s.term !== 'S2' ? bit(s.block, 0) : 0) | (s.term !== 'S1' ? bit(s.block, 1) : 0)
}
function maskOf(state: State, studentId: string, skip?: string): number {
  let mask = 0
  for (const id of state.sched.get(studentId) ?? []) if (id !== skip) mask |= bitsOf(state.sections.get(id)!)
  return mask
}

/** Empty blocks between the first and last class of each semester, plus blocks used in only one semester. */
function shape(mask: number): number {
  let n = 0
  for (let sem = 0; sem < 2; sem++) {
    let first = -1
    let last = -1
    let used = 0
    for (let b = 0; b < 8; b++) {
      if (!(mask & bit(b, sem))) continue
      if (first < 0) first = b
      last = b
      used++
    }
    if (used) n += last - first + 1 - used
  }
  for (let b = 0; b < 8; b++) if (!(mask & bit(b, 0)) !== !(mask & bit(b, 1))) n++
  return n
}

type Apart = Map<string, Set<string>>

/** Keep-apart pairs in both directions, so it holds whichever student carries the accommodation. */
function apartMap(state: State): Apart {
  const map: Apart = new Map()
  const add = (a: string, b: string): void => {
    const set = map.get(a)
    if (set) set.add(b)
    else map.set(a, new Set([b]))
  }
  for (const st of state.students.values()) {
    for (const a of st.accommodations) {
      if (a.type !== 'keepApart') continue
      add(st.id, a.student)
      add(a.student, st.id)
    }
  }
  return map
}

/** Hard accommodation limits for one student. `ok` ignores seats; `pins` maps course -> the section that must be used. */
function limitsFor(state: State, st: Student, apart: Apart): { ok: (s: Section) => boolean; pins: Map<string, Section> } {
  const blocked = new Set<number>()
  const avoid = new Set<string>()
  const need = new Map<string, string>()
  const pins = new Map<string, Section>()
  let lunch: Lunch | undefined
  for (const a of st.accommodations) {
    if (a.type === 'blockUnavailable') blocked.add(a.block)
    else if (a.type === 'lunch') lunch = a.lunch
    else if (a.type === 'teacherAvoid') avoid.add(a.teacher)
    else if (a.type === 'teacherRequired') need.set(a.course, a.teacher)
    else if (a.type === 'pinSection') {
      const s = state.sections.get(a.section)
      if (s) pins.set(s.course, s)
    }
  }
  const others = apart.get(st.id)
  const ok = (s: Section): boolean => {
    if (blocked.has(s.block) || avoid.has(s.teacher)) return false
    // The 7th-off placeholder is only for students on the athletic roster in every semester it covers.
    if (s.course === OFF7 && !semsOf(s.term).every((sem) => st.athlete.includes(sem))) return false
    if (lunch && s.block === LUNCH_BLOCK && s.lunch && s.lunch !== lunch) return false
    const teacher = need.get(s.course)
    if (teacher !== undefined && teacher !== s.teacher) return false
    const pin = pins.get(s.course)
    if (pin && pin.id !== s.id) return false
    if (others && !state.courses.get(s.course)?.placeholder) {
      const roster = state.roster.get(s.id)
      if (roster) for (const o of others) if (roster.has(o)) return false
    }
    return true
  }
  return { ok, pins }
}

/** Course codes the student should end up with: primary requests, plus the 7th-off placeholder for athletes who have it now. */
export function targetCourses(state: State, studentId: string): string[] {
  const student = state.students.get(studentId)
  if (!student) return []
  const held = [...(state.sched.get(studentId) ?? [])].map((id) => state.sections.get(id)!)
  const requests = state.requests.get(studentId) ?? []
  // No requests on file (the import had none): treat what they hold as what they should have.
  if (!requests.length) return [...new Set(held.sort((a, b) => a.block - b.block).map((s) => s.course))]
  const out = [...new Set(requests.filter((r) => !r.alt).map((r) => r.course))]
  if (student.athlete.length && !out.includes(OFF7) && held.some((s) => s.course === OFF7)) out.push(OFF7)
  return out
}

interface Found {
  sections: Section[]
  unplaced: string[]
  cost: number
  mask: number
}

// shortcut: greedy per-student search plus one-step repair, not an optimal solver; move to an integer-programming solver if placement rate on real data is poor
/** Up to `k` best schedules for one student, best first. Never changes `state`. */
function search(state: State, studentId: string, targets: string[], apart: Apart, k: number, budget: number): Found[] {
  const student = state.students.get(studentId)
  const current = state.sched.get(studentId)
  if (!student || !current) return []
  const { ok, pins } = limitsFor(state, student, apart)
  // A pinned section's course is scheduled even when it was never requested (resource period).
  const courses = [...pins.keys()].filter((c) => !targets.includes(c)).concat(targets)
  const n = courses.length

  interface Cand {
    s: Section
    bits: number
    cost: number
  }
  // A pin is a legal requirement, so it is allowed even when the section is full.
  const usable = (s: Section): boolean => ok(s) && (current.has(s.id) || pins.has(s.course) || fillOf(state, s.id) < s.cap)
  const candsFor = (code: string): Cand[] => {
    // Sections of one course in the same slot are interchangeable for the search: keep the cheapest.
    const bySlot = new Map<number, Cand>()
    for (const s of state.sectionsByCourse.get(code) ?? []) {
      if (!usable(s)) continue
      let cost = current.has(s.id) ? 0 : CHANGE + (s.cap ? Math.min(fillOf(state, s.id) / s.cap, 1) : 1)
      // 7th off should cover every semester the athlete is on the roster.
      if (code === OFF7) cost += SHAPE * (student.athlete.length - semsOf(s.term).length)
      const bits = bitsOf(s)
      const prev = bySlot.get(bits)
      if (!prev || cost < prev.cost) bySlot.set(bits, { s, bits, cost })
    }
    return [...bySlot.values()].sort((a, b) => a.cost - b.cost)
  }
  const cands = courses.map(candsFor)
  const placeholder = courses.map((c) => !!state.courses.get(c)?.placeholder)
  // Most constrained course first; ties keep request priority.
  const order = courses.map((_, i) => i).sort((a, b) => cands[a].length - cands[b].length || a - b)

  const best: Found[] = []
  const chosen: (Section | null)[] = new Array(n).fill(null)
  let nodes = budget

  // `off` = slots held by placeholders: they block the slot but are not classes, so they never count as gaps.
  const dfs = (pos: number, mask: number, off: number, cost: number): void => {
    if (best.length === k && cost >= best[k - 1].cost) return
    if (pos === n) {
      const total = cost + SHAPE * shape(mask & ~off)
      if (best.length === k && total >= best[k - 1].cost) return
      const found: Found = {
        sections: chosen.filter((s): s is Section => s !== null),
        unplaced: courses.filter((_, i) => !chosen[i]),
        cost: total,
        mask
      }
      let at = best.findIndex((f) => total < f.cost)
      if (at < 0) at = best.length
      best.splice(at, 0, found)
      if (best.length > k) best.pop()
      return
    }
    // The first dive always reaches a leaf, so there is a result before the budget can run out.
    if (--nodes < 0 && best.length) return
    const i = order[pos]
    for (const c of cands[i]) {
      if (c.bits & mask) continue
      chosen[i] = c.s
      dfs(pos + 1, mask | c.bits, placeholder[i] ? off | c.bits : off, cost + c.cost)
    }
    chosen[i] = null
    // Leaving a course out costs more the higher its request priority.
    dfs(pos + 1, mask, off, cost + UNPLACED + (n - i))
  }
  dfs(0, 0, 0, 0)

  // One alternate per primary that could not be placed, wherever it still fits.
  const alts = (state.requests.get(studentId) ?? []).filter((r) => r.alt).map((r) => r.course)
  if (alts.length) {
    for (const found of best) {
      let open = found.unplaced.length
      for (const code of alts) {
        if (!open) break
        if (found.sections.some((s) => s.course === code)) continue
        const pick = candsFor(code).find((c) => !(c.bits & found.mask))
        if (!pick) continue
        found.sections.push(pick.s)
        found.mask |= pick.bits
        open--
      }
    }
  }
  return best
}

function where(s: Section): string {
  return `block ${s.block}` + (s.term === 'Year' ? '' : `, semester ${s.term === 'S1' ? 1 : 2}`)
}

/** Describes going from the `before` sections to the `after` sections. `issuesAfter` is left for the caller. */
function makeFix(state: State, student: string, before: Set<string>, after: Set<string>, unplaced: string[]): Fix {
  const drops = [...before].filter((id) => !after.has(id))
  const adds = [...after].filter((id) => !before.has(id))
  const byCourse = new Map<string, { gone: Section[]; added: Section[] }>()
  const entry = (code: string): { gone: Section[]; added: Section[] } => {
    let e = byCourse.get(code)
    if (!e) byCourse.set(code, (e = { gone: [], added: [] }))
    return e
  }
  for (const id of adds) entry(state.sections.get(id)!.course).added.push(state.sections.get(id)!)
  for (const id of drops) entry(state.sections.get(id)!.course).gone.push(state.sections.get(id)!)
  const stillHeld = new Set([...after].map((id) => state.sections.get(id)!.course))

  const summary: string[] = []
  for (const [code, { gone, added }] of byCourse) {
    const title = courseTitle(state, code)
    let extra = gone
    if (added.length) {
      const to = added[0]
      if (gone.length) {
        summary.push(`Move ${title} from ${where(gone[0])} to ${where(to)} (${to.teacher})`)
        extra = gone.slice(1)
      } else summary.push(`Add ${title} in ${where(to)} (${to.teacher})`)
    }
    for (const s of extra) {
      summary.push(stillHeld.has(code) ? `Drop second copy of ${title} (${where(s)})` : `Drop ${title} (${where(s)})`)
    }
  }
  return { student, drops, adds, unplaced, issuesAfter: 0, summary }
}

/** Up to `max` valid schedules for one student, best first (fewest changes, then fewest issues). Does not change `state`. */
export function suggestFixes(state: State, studentId: string, max = 3): Fix[] {
  const current = state.sched.get(studentId)
  if (!current) return []
  const found = search(state, studentId, targetCourses(state, studentId), apartMap(state), max * 2, 20000)
  const fixes = found.map((f) => makeFix(state, studentId, current, new Set(f.sections.map((s) => s.id)), f.unplaced))
  const changes = (f: Fix): number => f.drops.length + f.adds.length
  if (!fixes.length || !changes(fixes[0])) return []
  const real = fixes.filter(changes)
  for (const fix of real) {
    for (const op of fixToOps(fix)) applyOp(state, op)
    fix.issuesAfter = checkStudent(state, studentId).length
    for (const section of fix.adds) applyOp(state, { type: 'drop', student: studentId, section })
    for (const section of fix.drops) applyOp(state, { type: 'enroll', student: studentId, section })
  }
  // Stable sort: search order (fewest changes) breaks ties.
  return real.sort((a, b) => a.unplaced.length - b.unplaced.length || a.issuesAfter - b.issuesAfter).slice(0, max)
}

/** Sections in `block` this student could add right now without a conflict, seats-available first. Does not change `state`. */
export function sectionsThatFit(state: State, studentId: string, block: number): Section[] {
  const student = state.students.get(studentId)
  if (!student) return []
  const { ok } = limitsFor(state, student, apartMap(state))
  const mask = maskOf(state, studentId)
  const held = new Set([...state.sched.get(studentId)!].map((id) => state.sections.get(id)!.course))
  const wanted = new Set(targetCourses(state, studentId))
  const full = (s: Section): boolean => fillOf(state, s.id) >= s.cap
  const out: Section[] = []
  for (const s of state.sections.values()) {
    if (s.block !== block || held.has(s.course) || bitsOf(s) & mask || !ok(s)) continue
    const course = state.courses.get(s.course)
    if (!course || !course.grades.includes(student.grade)) continue
    out.push(s)
  }
  const rank = (s: Section): number => (wanted.has(s.course) ? 0 : 2) + (full(s) ? 1 : 0)
  return out.sort((a, b) => rank(a) - rank(b) || courseTitle(state, a.course).localeCompare(courseTitle(state, b.course)) || fillOf(state, a.id) - fillOf(state, b.id))
}

export interface BuildOptions {
  /** Drop each student's current classes first instead of keeping what already works. */
  fromScratch?: boolean
  onProgress?: (done: number, total: number) => void
}

/**
 * Schedules many students. APPLIES its placements to `state` as it goes (pass a private copy),
 * and returns one Fix per student whose schedule changed, plus the demand report.
 */
export function buildAll(state: State, studentIds: string[], opts: BuildOptions = {}): BuildResult {
  const ids = [...new Set(studentIds)].filter((id) => state.students.has(id))
  const idSet = new Set(ids)
  const apart = apartMap(state)
  // Both taken before any drop: targets can depend on what the student holds now.
  const before = new Map(ids.map((id) => [id, new Set(state.sched.get(id))]))
  const targets = new Map(ids.map((id) => [id, targetCourses(state, id)]))
  if (opts.fromScratch) {
    for (const id of ids) for (const section of before.get(id)!) applyOp(state, { type: 'drop', student: id, section })
  }

  const seats = new Map<string, number>()
  for (const s of state.sections.values()) seats.set(s.course, (seats.get(s.course) ?? 0) + s.cap)
  const scarcity = new Map(ids.map((id) => [id, Math.min(Infinity, ...targets.get(id)!.map((c) => seats.get(c) ?? 0))]))
  const st = (id: string): Student => state.students.get(id)!
  const order = [...ids].sort(
    (a, b) =>
      Number(st(b).accommodations.length > 0) - Number(st(a).accommodations.length > 0) ||
      st(b).grade - st(a).grade ||
      scarcity.get(a)! - scarcity.get(b)!
  )

  const unplaced = new Map<string, string[]>()
  order.forEach((id, i) => {
    const [best] = search(state, id, targets.get(id)!, apart, 1, 2000)
    if (best) {
      const keep = new Set(best.sections.map((s) => s.id))
      for (const section of [...state.sched.get(id)!]) if (!keep.has(section)) applyOp(state, { type: 'drop', student: id, section })
      for (const section of keep) applyOp(state, { type: 'enroll', student: id, section })
      if (best.unplaced.length) unplaced.set(id, best.unplaced)
    }
    if ((i + 1) % 50 === 0 || i + 1 === order.length) opts.onProgress?.(i + 1, order.length)
  })

  // Repair: free a seat by moving one other student (only among `ids`) to another section of the same course.
  const swapIn = (id: string, code: string, secs: Section[]): boolean => {
    const { ok } = limitsFor(state, st(id), apart)
    const mask = maskOf(state, id)
    for (const s of secs) {
      if (bitsOf(s) & mask || !ok(s)) continue
      if (fillOf(state, s.id) < s.cap) {
        applyOp(state, { type: 'enroll', student: id, section: s.id })
        return true
      }
      for (const other of state.roster.get(s.id)!) {
        if (!idSet.has(other)) continue
        const theirs = limitsFor(state, st(other), apart)
        if (theirs.pins.has(code)) continue
        const free = maskOf(state, other, s.id)
        const to = secs.find((t) => t !== s && fillOf(state, t.id) < t.cap && !(bitsOf(t) & free) && theirs.ok(t))
        if (!to) continue
        applyOp(state, { type: 'drop', student: other, section: s.id })
        applyOp(state, { type: 'enroll', student: other, section: to.id })
        applyOp(state, { type: 'enroll', student: id, section: s.id })
        return true
      }
    }
    return false
  }
  for (const [id, list] of unplaced) {
    for (const code of [...list]) {
      const secs = state.sectionsByCourse.get(code) ?? []
      // No open seat anywhere means a real shortage: there is nothing to swap into.
      if (!secs.some((s) => fillOf(state, s.id) < s.cap)) continue
      if (swapIn(id, code, secs)) list.splice(list.indexOf(code), 1)
    }
    if (!list.length) unplaced.delete(id)
  }

  const fixes: Fix[] = []
  for (const id of ids) {
    const now = state.sched.get(id)!
    const was = before.get(id)!
    if (now.size === was.size && [...now].every((s) => was.has(s))) continue
    const fix = makeFix(state, id, was, now, unplaced.get(id) ?? [])
    fix.issuesAfter = checkStudent(state, id).length
    fixes.push(fix)
  }

  const requested = new Map<string, number>()
  for (const list of targets.values()) for (const c of list) requested.set(c, (requested.get(c) ?? 0) + 1)
  const rows = new Map<string, DemandRow>()
  for (const list of unplaced.values()) {
    for (const course of list) {
      const row = rows.get(course)
      if (row) row.unplaced++
      else rows.set(course, { course, requested: requested.get(course) ?? 0, seats: seats.get(course) ?? 0, unplaced: 1 })
    }
  }
  return {
    fixes,
    students: ids.length,
    fullyPlaced: ids.length - unplaced.size,
    demand: [...rows.values()].sort((a, b) => b.unplaced - a.unplaced)
  }
}

/** The changes that apply a fix: drops first, then adds. */
export function fixToOps(fix: Fix): OpBody[] {
  return [
    ...fix.drops.map((section): OpBody => ({ type: 'drop', student: fix.student, section })),
    ...fix.adds.map((section): OpBody => ({ type: 'enroll', student: fix.student, section }))
  ]
}
