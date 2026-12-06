import { describe, expect, it } from 'vitest'
import { applyOp, slotsOf, type State } from './changelog'
import type { Section } from './model'
import { buildAll, fixToOps, sectionsThatFit, suggestFixes, targetCourses } from './solver'
import { course, mini, section, student } from './testkit'

const dump = (state: State): string =>
  JSON.stringify([...state.sched].map(([id, set]) => [id, [...set].sort()])) +
  JSON.stringify([...state.roster].map(([id, set]) => [id, [...set].sort()]))

function expectValid(state: State): void {
  for (const [id, ids] of state.sched) {
    const slots = [...ids].flatMap((s) => slotsOf(state.sections.get(s)!))
    expect(new Set(slots).size, `slot conflict for ${id}`).toBe(slots.length)
  }
  for (const [id, roster] of state.roster) expect(roster.size, `over cap ${id}`).toBeLessThanOrEqual(state.sections.get(id)!.cap)
}

describe('suggestFixes', () => {
  it('resolves a conflict by moving one class', () => {
    const state = mini({
      courses: [course('ENG'), course('MATH')],
      sections: [section('ENG-1', 'ENG', 3), section('MATH-1', 'MATH', 3), section('MATH-2', 'MATH', 5)],
      students: [student('s')],
      requests: { s: ['ENG', 'MATH'] },
      enrolled: { s: ['ENG-1', 'MATH-1'] }
    })
    const [fix] = suggestFixes(state, 's')
    expect(fix.drops).toEqual(['MATH-1'])
    expect(fix.adds).toEqual(['MATH-2'])
    expect(fix.unplaced).toEqual([])
    expect(fix.summary[0]).toContain('Move MATH from block 3 to block 5')
  })

  it('avoids a full section, but keeps a full section the student already holds', () => {
    const parts = {
      courses: [course('A')],
      sections: [section('A-1', 'A', 1, { cap: 1 }), section('A-2', 'A', 2)],
      students: [student('s'), student('o')],
      requests: { s: ['A'] }
    }
    const [fix] = suggestFixes(mini({ ...parts, enrolled: { o: ['A-1'] } }), 's')
    expect(fix.adds).toEqual(['A-2'])
    expect(fix.summary).toEqual(['Add A in block 2 (T A-2)'])
    expect(suggestFixes(mini({ ...parts, enrolled: { s: ['A-1'] } }), 's')).toEqual([])
  })

  it('drops unrequested classes and second copies', () => {
    const state = mini({
      courses: [course('A'), course('B')],
      sections: [section('A-1', 'A', 1), section('A-2', 'A', 2), section('B-1', 'B', 3)],
      students: [student('s')],
      requests: { s: ['A'] },
      enrolled: { s: ['A-1', 'A-2', 'B-1'] }
    })
    const [fix] = suggestFixes(state, 's')
    expect(fix.drops.sort()).toEqual(['A-2', 'B-1'])
    expect(fix.summary).toContain('Drop second copy of A (block 2)')
    expect(fix.summary).toContain('Drop B (block 3)')
  })

  it('respects accommodations', () => {
    const sections = [section('A-1', 'A', 1, { teacher: 'Lee' }), section('A-2', 'A', 2, { teacher: 'Park' }), section('A-3', 'A', 2, { teacher: 'Lee' })]
    const one = (accommodations: ReturnType<typeof student>['accommodations'], requests = ['A']): string[] => {
      const state = mini({ courses: [course('A')], sections, students: [student('s', { accommodations }), student('o')], requests: { s: requests }, enrolled: { o: ['A-1'] } })
      return suggestFixes(state, 's')[0]?.adds ?? []
    }
    expect(one([{ type: 'blockUnavailable', block: 2 }])).toEqual(['A-1'])
    expect(one([{ type: 'teacherAvoid', teacher: 'Park' }, { type: 'blockUnavailable', block: 1 }])).toEqual(['A-3'])
    expect(one([{ type: 'teacherRequired', course: 'A', teacher: 'Park' }])).toEqual(['A-2'])
    expect(one([{ type: 'pinSection', section: 'A-1' }])).toEqual(['A-1'])
    // A pinned section is scheduled even when it was not requested.
    expect(one([{ type: 'pinSection', section: 'A-3' }], [])).toEqual(['A-3'])
    // 'o' sits in A-1, so keep-apart leaves block 2; with block 2 also closed nothing fits.
    expect(one([{ type: 'keepApart', student: 'o' }])).toEqual(['A-2'])
    expect(one([{ type: 'keepApart', student: 'o' }, { type: 'blockUnavailable', block: 2 }])).toEqual([])
  })

  it('honors a required lunch on block 4', () => {
    const state = mini({
      courses: [course('A')],
      sections: [section('A-1', 'A', 4, { lunch: 'A' }), section('A-2', 'A', 4, { lunch: 'B', cap: 30 })],
      students: [student('s', { accommodations: [{ type: 'lunch', lunch: 'B' }] })],
      requests: { s: ['A'] }
    })
    expect(suggestFixes(state, 's')[0].adds).toEqual(['A-2'])
  })

  it('pairs two semester courses into one block', () => {
    const state = mini({
      courses: [course('H', { semester: true }), course('E', { semester: true }), course('Y')],
      sections: [
        section('Y-1', 'Y', 1),
        section('H-5', 'H', 5, { term: 'S1' }),
        section('H-2', 'H', 2, { term: 'S1' }),
        section('E-6', 'E', 6, { term: 'S2' }),
        section('E-2', 'E', 2, { term: 'S2' })
      ],
      students: [student('s')],
      requests: { s: ['Y', 'H', 'E'] }
    })
    expect(suggestFixes(state, 's')[0].adds.sort()).toEqual(['E-2', 'H-2', 'Y-1'])
  })

  it('reports a course that cannot fit, keeping the higher-priority one', () => {
    const state = mini({
      courses: [course('X'), course('Y'), course('Z')],
      sections: [section('X-1', 'X', 1), section('Y-1', 'Y', 1), section('Z-1', 'Z', 2)],
      students: [student('s')],
      requests: { s: ['X', 'Y'] }
    })
    const [fix] = suggestFixes(state, 's')
    expect(fix.adds).toEqual(['X-1'])
    expect(fix.unplaced).toEqual(['Y'])
    // With an alternate on file, the alternate fills in for the course that could not fit.
    state.requests.get('s')!.push({ student: 's', course: 'Z', alt: true })
    const [alt] = suggestFixes(state, 's')
    expect(alt.adds.sort()).toEqual(['X-1', 'Z-1'])
    expect(alt.unplaced).toEqual(['Y'])
  })

  it('leaves state unchanged, and applying the fix leaves nothing more to fix', () => {
    const state = mini({
      courses: [course('ENG'), course('MATH'), course('SCI')],
      sections: [section('ENG-1', 'ENG', 3), section('MATH-1', 'MATH', 3), section('MATH-2', 'MATH', 5), section('SCI-1', 'SCI', 4), section('SCI-2', 'SCI', 6)],
      students: [student('s')],
      requests: { s: ['ENG', 'MATH', 'SCI'] },
      enrolled: { s: ['ENG-1', 'MATH-1'] }
    })
    const before = dump(state)
    const fixes = suggestFixes(state, 's')
    expect(fixes.length).toBeGreaterThan(1)
    expect(dump(state)).toBe(before)
    for (const op of fixToOps(fixes[0])) applyOp(state, op)
    expectValid(state)
    expect(suggestFixes(state, 's')).toEqual([])
  })
})

describe('targetCourses and sectionsThatFit', () => {
  it('uses held courses when there are no requests, and keeps 7th off for athletes', () => {
    const state = mini({
      courses: [course('A'), course('ATHDIR', { placeholder: true })],
      sections: [section('A-1', 'A', 1), section('OFF', 'ATHDIR', 7, { cap: 9999 })],
      students: [student('s'), student('ath', { athlete: ['S1', 'S2'] }), student('non')],
      requests: { ath: ['A'], non: ['A'] },
      enrolled: { s: ['A-1'], ath: ['OFF'], non: ['OFF'] }
    })
    expect(targetCourses(state, 's')).toEqual(['A'])
    expect(targetCourses(state, 'ath')).toEqual(['A', 'ATHDIR'])
    expect(targetCourses(state, 'non')).toEqual(['A'])
  })

  it('gives 7th off only for the semesters a student is on the athletic roster', () => {
    const state = mini({
      courses: [course('A'), course('ATHDIR', { placeholder: true })],
      sections: [
        section('A-1', 'A', 1),
        section('OFF-Y', 'ATHDIR', 7, { cap: 9999 }),
        section('OFF-1', 'ATHDIR', 7, { cap: 9999, term: 'S1' }),
        section('OFF-2', 'ATHDIR', 7, { cap: 9999, term: 'S2' })
      ],
      students: [student('both', { athlete: ['S1', 'S2'] }), student('fall', { athlete: ['S1'] }), student('non')],
      requests: { both: ['A', 'ATHDIR'], fall: ['A', 'ATHDIR'], non: ['A', 'ATHDIR'] },
      enrolled: { non: ['OFF-Y'] }
    })
    expect(suggestFixes(state, 'both')[0].adds.sort()).toEqual(['A-1', 'OFF-Y'])
    expect(suggestFixes(state, 'fall')[0].adds.sort()).toEqual(['A-1', 'OFF-1'])
    // A non-athlete never gets it, and loses one they hold.
    const [fix] = suggestFixes(state, 'non')
    expect(fix.adds).toEqual(['A-1'])
    expect(fix.drops).toEqual(['OFF-Y'])
    expect(fix.unplaced).toEqual(['ATHDIR'])
    expect(sectionsThatFit(state, 'fall', 7).map((s) => s.id)).toEqual(['OFF-1'])
    const result = buildAll(state, ['both', 'fall', 'non'])
    expect([...state.sched.get('fall')!].sort()).toEqual(['A-1', 'OFF-1'])
    expect([...state.sched.get('non')!]).toEqual(['A-1'])
    expect(result.demand).toEqual([{ course: 'ATHDIR', requested: 3, seats: 29997, unplaced: 1 }])
  })

  it('lists what fits in a block, requested first, full last', () => {
    const state = mini({
      courses: [course('A'), course('B'), course('C', { grades: [12] }), course('D')],
      sections: [section('A-1', 'A', 2, { cap: 1 }), section('B-1', 'B', 2), section('C-1', 'C', 2), section('D-1', 'D', 2), section('D-2', 'D', 3)],
      students: [student('s'), student('o')],
      requests: { s: ['D'] },
      enrolled: { o: ['A-1'] }
    })
    expect(sectionsThatFit(state, 's', 2).map((x) => x.id)).toEqual(['D-1', 'B-1', 'A-1'])
    applyOp(state, { type: 'enroll', student: 's', section: 'B-1' })
    expect(sectionsThatFit(state, 's', 2)).toEqual([])
  })
})

describe('buildAll', () => {
  it('moves another student to free a seat when that is the only way', () => {
    const state = mini({
      courses: [course('A'), course('B')],
      sections: [section('A-1', 'A', 1, { cap: 1 }), section('A-2', 'A', 2, { cap: 1 }), section('B-1', 'B', 2)],
      students: [student('x', { grade: 12 }), student('y', { grade: 9 })],
      requests: { x: ['A'], y: ['B', 'A'] }
    })
    const result = buildAll(state, ['x', 'y'])
    expect([...state.sched.get('x')!]).toEqual(['A-2'])
    expect([...state.sched.get('y')!].sort()).toEqual(['A-1', 'B-1'])
    expect(result.fullyPlaced).toBe(2)
    expect(result.demand).toEqual([])
    expect(result.fixes.map((f) => f.student).sort()).toEqual(['x', 'y'])
    expectValid(state)
  })

  it('reports demand when there are not enough seats', () => {
    const state = mini({
      courses: [course('A')],
      sections: [section('A-1', 'A', 1, { cap: 2 })],
      students: [student('a'), student('b'), student('c')],
      requests: { a: ['A'], b: ['A'], c: ['A'] }
    })
    const result = buildAll(state, ['a', 'b', 'c'])
    expect(result.fullyPlaced).toBe(2)
    expect(result.demand).toEqual([{ course: 'A', requested: 3, seats: 2, unplaced: 1 }])
    expectValid(state)
  })

  it('schedules 200 students with no conflict and no section over cap', () => {
    // 10 year courses and 4 semester courses; every student asks for 5 year courses and 2 semester courses.
    const courses = [...Array(10).keys()].map((i) => course('Y' + i)).concat([...Array(4).keys()].map((i) => course('H' + i, { semester: true })))
    const sections: Section[] = []
    for (let i = 0; i < 10; i++) for (let j = 0; j < 5; j++) sections.push(section(`Y${i}-${j}`, 'Y' + i, ((i * 3 + j) % 7) + 1, { cap: 24 }))
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) sections.push(section(`H${i}-${j}`, 'H' + i, ((i + j) % 7) + 1, { cap: 20, term: j % 2 ? 'S2' : 'S1' }))
    const ids = [...Array(200).keys()].map((k) => 's' + k)
    const requests: Record<string, string[]> = {}
    ids.forEach((id, k) => (requests[id] = [0, 1, 2, 3, 4].map((j) => 'Y' + ((k + j * 3) % 10)).concat(['H' + (k % 4), 'H' + ((k + 1) % 4)])))
    const students = ids.map((id, k) => student(id, { grade: ([9, 10, 11, 12] as const)[k % 4], accommodations: k % 25 ? [] : [{ type: 'blockUnavailable', block: 1 }] }))
    const state = mini({ courses, sections, students, requests })

    let calls = 0
    const start = performance.now()
    const result = buildAll(state, ids, { fromScratch: true, onProgress: () => calls++ })
    const ms = performance.now() - start
    console.log(`buildAll: 200 students in ${ms.toFixed(0)} ms, ${result.fullyPlaced} fully placed, demand ${JSON.stringify(result.demand)}`)

    expectValid(state)
    expect(calls).toBe(4)
    expect(result.students).toBe(200)
    expect(result.fullyPlaced).toBeGreaterThanOrEqual(190)
    for (const id of ids.filter((_, k) => k % 25 === 0)) expect([...state.sched.get(id)!].every((s) => state.sections.get(s)!.block !== 1)).toBe(true)
    // Running again on a finished build changes nothing.
    expect(buildAll(state, ids).fixes).toEqual([])
    expect(ms).toBeLessThan(2000)
  })
})
