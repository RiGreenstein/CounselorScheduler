// Builds a made-up school from the real course catalog, schedules it, then breaks about half the
// schedules in the ways students actually report. No real student data is involved.
import rawCatalog from '../../data/catalog-2026-27.json'
import { applyOp, buildState, sectionsOf, type State } from './changelog'
import {
  DEFAULT_SETTINGS,
  LUNCH_BLOCK,
  OFF7,
  type Accommodation,
  type Catalog,
  type Course,
  type Grade,
  type Lunch,
  type Request,
  type Section,
  type Sem,
  type Snapshot,
  type Student
} from './model'
import { checkAll, checkStudent } from './rules'
import { buildAll } from './solver'

const FIRST = [
  'Aaliyah', 'Aiden', 'Alejandro', 'Amara', 'Andre', 'Anh', 'Aria', 'Ben', 'Bianca', 'Caleb', 'Camila', 'Chloe',
  'Daniel', 'Diego', 'Elena', 'Eli', 'Emma', 'Ethan', 'Fatima', 'Gabriel', 'Grace', 'Hana', 'Henry', 'Imani',
  'Isaac', 'Isabella', 'Jalen', 'Jasmine', 'Jin', 'Jordan', 'Julia', 'Kai', 'Kenji', 'Kiara', 'Leila', 'Leo',
  'Lucas', 'Luna', 'Malik', 'Maya', 'Mei', 'Mia', 'Miguel', 'Nadia', 'Nathan', 'Nina', 'Noah', 'Olivia', 'Omar',
  'Priya', 'Quinn', 'Rafael', 'Riya', 'Rosa', 'Samir', 'Sofia', 'Tariq', 'Theo', 'Valeria', 'Wei', 'Xavier',
  'Yuki', 'Zara', 'Zoe'
]
const LAST = [
  'Adams', 'Aguilar', 'Ali', 'Baker', 'Bautista', 'Brown', 'Castillo', 'Chan', 'Chen', 'Cheng', 'Cruz', 'Davis',
  'Diaz', 'Edwards', 'Fong', 'Garcia', 'Gomez', 'Green', 'Gupta', 'Hall', 'Hernandez', 'Ho', 'Huang', 'Ito',
  'Jackson', 'Johnson', 'Kim', 'Kumar', 'Lam', 'Lee', 'Leung', 'Lewis', 'Li', 'Lin', 'Liu', 'Lopez', 'Martin',
  'Martinez', 'Mendoza', 'Miller', 'Morales', 'Nakamura', 'Ng', 'Nguyen', 'Ortiz', 'Park', 'Patel', 'Perez',
  'Pham', 'Ramirez', 'Reyes', 'Rivera', 'Robinson', 'Rodriguez', 'Santos', 'Sato', 'Scott', 'Shah', 'Singh',
  'Smith', 'Tan', 'Taylor', 'Thomas', 'Torres', 'Tran', 'Tsang', 'Walker', 'Wang', 'Williams', 'Wong', 'Wu',
  'Yang', 'Yee', 'Young', 'Yu', 'Zhang', 'Zhou'
]
const COUNSELORS = ['Ms. Alvarez', 'Mr. Chow', 'Ms. Okafor', 'Mr. Petrov', 'Ms. Sandoval', 'Mr. Whitfield']

/** Small seeded generator, so the demo school is identical every time. */
function makeRandom(seed: number) {
  let a = seed >>> 0
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number): number => Math.floor(next() * n)
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]
  const chance = (p: number): boolean => next() < p
  const shuffle = <T>(list: T[]): T[] => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = int(i + 1)
      ;[list[i], list[j]] = [list[j], list[i]]
    }
    return list
  }
  return { next, int, pick, chance, shuffle }
}

export function generateDemo(seed = 1, size = 2700): Snapshot {
  const r = makeRandom(seed)
  const catalog = rawCatalog as unknown as Catalog
  const courses = new Map(catalog.courses.map((c) => [c.code, c]))
  const inRequired = new Set(catalog.required.flatMap((g) => g.anyOf.flat()))

  // ---- students, split into counselor caseloads by last name ----
  const students: Student[] = []
  for (let i = 0; i < size; i++) {
    const athlete: Sem[] = r.chance(0.18) ? r.pick<Sem[]>([['S1'], ['S2'], ['S1', 'S2'], ['S1', 'S2']]) : []
    students.push({
      id: String(300001 + i),
      last: r.pick(LAST),
      first: r.pick(FIRST),
      grade: (9 + Math.floor((i * 4) / size)) as Grade,
      counselor: '',
      athlete,
      accommodations: []
    })
  }
  const byName = [...students].sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
  byName.forEach((s, i) => (s.counselor = COUNSELORS[Math.floor((i * COUNSELORS.length) / size)]))

  // ---- course requests that follow the grade rules ----
  const requests: Request[] = []
  const wanted = new Map<string, string[]>()
  const load = (codes: string[]): number =>
    codes.reduce((n, c) => n + (courses.get(c)!.placeholder ? 0 : courses.get(c)!.semester ? 0.5 : 1), 0)

  for (const st of students) {
    const chosen: string[] = []
    const families = new Set<string>()
    const add = (code: string): void => {
      const c = courses.get(code)
      if (!c || chosen.includes(code)) return
      chosen.push(code)
      if (c.family) families.add(c.family)
      if (c.coreq) add(c.coreq)
    }
    for (const group of catalog.required) {
      if (group.grade !== st.grade) continue
      ;(r.chance(0.65) ? group.anyOf[0] : r.pick(group.anyOf)).forEach(add)
    }
    let target = st.grade === 12 ? r.pick([5, 6, 6]) : r.pick([6, 6, 7])
    if (st.athlete.length) target = Math.min(target, 6)

    const electives = (semester?: boolean): Course[] =>
      catalog.courses.filter(
        (c) =>
          !c.placeholder &&
          !inRequired.has(c.code) &&
          c.grades.includes(st.grade) &&
          !chosen.includes(c.code) &&
          !(c.family && families.has(c.family)) &&
          !(c.coreq && !c.grades.includes(st.grade)) &&
          // one world language at a time
          !(c.category === 'E' && chosen.some((x) => courses.get(x)!.category === 'E')) &&
          (semester === undefined || c.semester === semester)
      )
    const weighted = (pool: Course[]): Course => {
      const langs = pool.filter((c) => c.category === 'E')
      const arts = pool.filter((c) => c.category === 'F')
      const roll = r.next()
      if (langs.length && roll < 0.45) return r.pick(langs)
      if (arts.length && roll < 0.7) return r.pick(arts)
      return r.pick(pool)
    }
    while (load(chosen) < target) {
      const pool = electives()
      if (!pool.length) break
      add(weighted(pool).code)
    }
    // Half-year classes come in pairs so no block sits empty for a semester.
    if (chosen.filter((c) => courses.get(c)!.semester).length % 2 === 1) {
      const pool = electives(true)
      if (pool.length) add(r.pick(pool).code)
    }
    // Athletes ask for 7th block off when there is room for it.
    if (st.athlete.length && load(chosen) <= 6) chosen.push(OFF7)

    wanted.set(st.id, chosen)
    for (const course of chosen) requests.push({ student: st.id, course })
  }

  // ---- master schedule sized to demand ----
  const demand = new Map<string, number>()
  for (const req of requests) demand.set(req.course, (demand.get(req.course) ?? 0) + 1)

  interface Teacher {
    name: string
    room: string
    load: number
    slots: Set<string>
    lunch: Lunch
  }
  const staff = new Map<string, Teacher[]>()
  const usedNames = new Set<string>()
  const teacherFor = (category: string, slots: string[], weight: number): Teacher => {
    let pool = staff.get(category)
    if (!pool) staff.set(category, (pool = []))
    let t = pool.find((x) => x.load + weight <= 5 && slots.every((s) => !x.slots.has(s)))
    if (!t) {
      let name = ''
      do name = `${r.pick(LAST)}, ${String.fromCharCode(65 + r.int(26))}.`
      while (usedNames.has(name))
      usedNames.add(name)
      const room = 100 + r.int(260)
      t = { name, room: String(room), load: 0, slots: new Set(), lunch: room % 2 ? 'A' : 'B' }
      pool.push(t)
    }
    t.load += weight
    slots.forEach((s) => t!.slots.add(s))
    return t
  }

  const sections: Section[] = []
  const SEATS = 29 // plan sections at 29 students, cap them at 32, so there is a little room to move
  for (const [code, count] of [...demand].sort((a, b) => a[0].localeCompare(b[0]))) {
    const c = courses.get(code)!
    if (c.placeholder) continue
    let n = Math.ceil(count / SEATS)
    if (c.semester) n = Math.max(2, n + (n % 2))
    const start = r.int(7)
    const zeroBlock = !c.semester && n >= 4 && r.chance(0.25)
    for (let i = 0; i < n; i++) {
      // Step by 3 through blocks 1-7 so a course's sections land in different blocks.
      const spot = c.semester ? Math.floor(i / 2) : i
      const block = zeroBlock && i === n - 1 ? 0 : ((start + spot * 3) % 7) + 1
      const term = c.semester ? (i % 2 ? 'S2' : 'S1') : 'Year'
      const slots = term === 'Year' ? [`${block}:S1`, `${block}:S2`] : [`${block}:${term}`]
      const t = teacherFor(c.category, slots, c.semester ? 0.5 : 1)
      sections.push({
        id: `${code}-${i + 1}`,
        course: code,
        teacher: t.name,
        block,
        term,
        room: t.room,
        cap: 32,
        ...(block === LUNCH_BLOCK ? { lunch: t.lunch } : {})
      })
    }
  }
  for (const term of ['Year', 'S1', 'S2'] as const) {
    sections.push({ id: `${OFF7}-${term}`, course: OFF7, teacher: 'Athletic Director', block: 7, term, room: 'Gym', cap: 5000 })
  }

  // ---- accommodations the schedule must respect ----
  for (const st of students) {
    if (!r.chance(0.05)) continue
    const codes = wanted.get(st.id)!
    const light = load(codes) <= 6 && !codes.includes(OFF7)
    const kind = r.int(light ? 4 : 2)
    if (kind === 0) {
      st.accommodations = [{ type: 'lunch', lunch: r.pick<Lunch>(['A', 'B']) }]
      st.note = '504 plan: needs a set lunch time.'
    } else if (kind === 1) {
      st.accommodations = [{ type: 'blockUnavailable', block: 0 }]
      st.note = 'IEP: no classes before block 1.'
    } else if (kind === 2) {
      st.accommodations = [{ type: 'blockUnavailable', block: 1 }]
      st.note = '504 plan: late start, no block 1.'
    } else {
      st.accommodations = [{ type: 'blockUnavailable', block: 7 }]
      st.note = 'IEP: early release, no block 7.'
    }
  }

  // ---- schedule everyone the way the app would ----
  const snap: Snapshot = {
    id: `demo-${seed}`,
    created: '2026-08-01T00:00:00.000Z',
    label: 'Demo school (made-up students)',
    catalog,
    sections,
    students,
    requests,
    enrollments: [],
    settings: { ...DEFAULT_SETTINGS, counselors: COUNSELORS }
  }
  const state = buildState(snap)
  buildAll(state, students.map((s) => s.id))

  // Two block 4 classes are missing their lunch assignment, as happens with real exports.
  const lunchless = r.shuffle(sections.filter((s) => s.block === LUNCH_BLOCK && s.lunch)).slice(0, 2)
  for (const s of lunchless) delete s.lunch

  // ---- break schedules until about half the school has a problem ----
  // "Problem" means an error; warnings alone (a free block, a class to double-check) do not count.
  const issues = checkAll(state)
  const clean = r.shuffle(students.filter((s) => !issues.get(s.id)!.some((i) => i.severity === 'error')).map((s) => s.id))
  const toBreak = Math.max(0, Math.round(size * 0.5) - (size - clean.length))
  for (const id of clean.slice(0, toBreak)) breakSchedule(state, id, r)

  return {
    ...snap,
    students: [...state.students.values()],
    enrollments: [...state.sched].flatMap(([student, ids]) => [...ids].map((section) => ({ student, section })))
  }
}

type Random = ReturnType<typeof makeRandom>

const BREAKS: [weight: number, kind: string][] = [
  [30, 'missing'],
  [8, 'twoClasses'],
  [14, 'duplicate'],
  [14, 'conflict'],
  [8, 'wrongLevel'],
  [8, 'notRequested'],
  [8, 'seventh'],
  [10, 'accommodation']
]

/** Damages one clean schedule in a realistic way. Tries another kind if the first leaves no detectable problem. */
function breakSchedule(state: State, id: string, r: Random): void {
  const st = state.students.get(id)!
  const real = (): Section[] => sectionsOf(state, id).filter((s) => !state.courses.get(s.course)?.placeholder)
  const taken = (): Set<string> => new Set(sectionsOf(state, id).flatMap((s) => (s.term === 'Year' ? [`${s.block}:S1`, `${s.block}:S2`] : [`${s.block}:${s.term}`])))
  const slots = (s: Section): string[] => (s.term === 'Year' ? [`${s.block}:S1`, `${s.block}:S2`] : [`${s.block}:${s.term}`])
  const enroll = (section: string): void => applyOp(state, { type: 'enroll', student: id, section })
  const drop = (section: string): void => applyOp(state, { type: 'drop', student: id, section })
  // Random, not fullest-first: a few classes end up one or two over their limit, none absurdly so.
  const anyOf = (list: Section[]): Section | undefined => (list.length ? r.pick(list) : undefined)

  const total = BREAKS.reduce((n, [w]) => n + w, 0)
  for (let attempt = 0; attempt < 6; attempt++) {
    let roll = r.next() * total
    const kind = BREAKS.find(([w]) => (roll -= w) < 0)![1]
    const mine = real()
    if (!mine.length) return

    if (kind === 'missing') {
      r.shuffle(mine).slice(0, r.chance(0.7) ? 1 : 2).forEach((s) => drop(s.id))
    } else if (kind === 'twoClasses') {
      r.shuffle(mine).slice(2).forEach((s) => drop(s.id))
    } else if (kind === 'duplicate') {
      const busy = taken()
      const options = mine.flatMap((s) => (state.sectionsByCourse.get(s.course) ?? []).filter((o) => o.id !== s.id))
      const free = options.filter((o) => slots(o).every((k) => !busy.has(k)))
      const extra = anyOf(free.length ? free : options)
      if (extra) enroll(extra.id)
    } else if (kind === 'conflict') {
      const busy = taken()
      for (const s of r.shuffle(mine)) {
        const clash = anyOf((state.sectionsByCourse.get(s.course) ?? []).filter((o) => o.block !== s.block && slots(o).some((k) => busy.has(k))))
        if (!clash) continue
        drop(s.id)
        enroll(clash.id)
        break
      }
    } else if (kind === 'wrongLevel') {
      for (const s of r.shuffle(mine)) {
        const family = state.courses.get(s.course)?.family
        if (!family) continue
        const siblings = [...state.sections.values()].filter((o) => o.course !== s.course && state.courses.get(o.course)?.family === family)
        const swap = siblings.find((o) => o.block === s.block && o.term === s.term) ?? siblings[0]
        if (!swap) continue
        drop(s.id)
        enroll(swap.id)
        break
      }
    } else if (kind === 'notRequested') {
      const s = r.pick(mine)
      const asked = new Set((state.requests.get(id) ?? []).map((q) => q.course))
      const others = [...state.sections.values()].filter(
        (o) => o.block === s.block && o.term === s.term && !asked.has(o.course) && state.courses.get(o.course)!.grades.includes(st.grade) && !state.courses.get(o.course)!.placeholder
      )
      if (others.length) {
        drop(s.id)
        enroll(r.pick(others).id)
      }
    } else if (kind === 'seventh') {
      const off = sectionsOf(state, id).find((s) => s.course === OFF7)
      const seventh = mine.find((s) => s.block === 7)
      if (off) {
        // An athlete who asked for 7th off gets a class there instead.
        drop(off.id)
        const cls = [...state.sections.values()].find((o) => o.block === 7 && o.term === 'Year' && !state.courses.get(o.course)!.placeholder && state.courses.get(o.course)!.grades.includes(st.grade))
        if (cls) enroll(cls.id)
      } else if (!st.athlete.length) {
        // A student who is not on any roster is given 7th off.
        if (seventh) drop(seventh.id)
        enroll(`${OFF7}-Year`)
      }
    } else {
      const s = r.pick(mine)
      const lunch = mine.find((x) => x.block === LUNCH_BLOCK && x.lunch)
      const acc: Accommodation =
        lunch && r.chance(0.3)
          ? { type: 'lunch', lunch: lunch.lunch === 'A' ? 'B' : 'A' }
          : r.chance(0.6)
            ? { type: 'blockUnavailable', block: s.block }
            : { type: 'teacherAvoid', teacher: s.teacher }
      applyOp(state, { type: 'setAccommodations', student: id, accommodations: [acc] })
      applyOp(state, {
        type: 'note',
        student: id,
        note:
          acc.type === 'lunch'
            ? `504 plan: needs ${acc.lunch} lunch.`
            : acc.type === 'blockUnavailable'
              ? `IEP: not available during block ${acc.block}.`
              : `Do not place with ${s.teacher} (family request on file).`
      })
    }
    if (checkStudent(state, id).some((i) => i.severity === 'error')) return
  }
}
