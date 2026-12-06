import { describe, expect, it } from 'vitest'
import { applyOp, buildState, invertOp, parseChangeFile, type State } from './changelog'
import type { Op, OpBody } from './model'
import { course, mini, section, student } from './testkit'

const base = () =>
  mini({
    courses: [course('A'), course('B')],
    sections: [section('a1', 'A', 1, { cap: 1 }), section('a2', 'A', 2), section('b1', 'B', 3)],
    students: [student('s1'), student('s2')],
    enrolled: { s1: ['b1'] }
  })

const op = (id: string, ts: string, by: string, body: object): Op => ({ id, ts, by, ...body }) as Op
const shape = (s: State) => [...s.sched].map(([id, set]) => [id, [...set].sort()])

describe('change log', () => {
  const alvarez = [
    op('1', '2026-09-01T10:00:00Z', 'Alvarez', { type: 'enroll', student: 's1', section: 'a1' }),
    op('3', '2026-09-01T10:02:00Z', 'Alvarez', { type: 'drop', student: 's1', section: 'b1' })
  ]
  const chow = [
    op('2', '2026-09-01T10:01:00Z', 'Chow', { type: 'enroll', student: 's2', section: 'a1' }),
    op('4', '2026-09-01T10:03:00Z', 'Chow', { type: 'note', student: 's2', note: 'Called home' })
  ]

  it('gives the same result whichever counselor file is read first', () => {
    const one = buildState(base().snap, [...alvarez, ...chow])
    const two = buildState(base().snap, [...chow, ...alvarez])
    expect(shape(one)).toEqual(shape(two))
    expect(one.students.get('s2')!.note).toBe('Called home')
  })

  it('lets two counselors take the last seat and shows the class as over its limit', () => {
    const state = buildState(base().snap, [...alvarez, ...chow])
    expect(state.roster.get('a1')!.size).toBe(2) // cap is 1: surfaced by overCapSections, not blocked
  })

  it('ignores repeats and changes that point at things that no longer exist', () => {
    const state = base()
    applyOp(state, { type: 'enroll', student: 's1', section: 'b1' })
    applyOp(state, { type: 'enroll', student: 's1', section: 'gone' })
    applyOp(state, { type: 'enroll', student: 'nobody', section: 'a1' })
    applyOp(state, { type: 'drop', student: 's2', section: 'a1' })
    expect(shape(state)).toEqual(shape(base()))
  })

  it('undoes every kind of change', () => {
    const state = base()
    const before = JSON.stringify([shape(state), [...state.students.values()]])
    const changes: OpBody[] = [
      { type: 'drop', student: 's1', section: 'b1' },
      { type: 'enroll', student: 's1', section: 'a2' },
      { type: 'setAccommodations', student: 's1', accommodations: [{ type: 'blockUnavailable', block: 1 }] },
      { type: 'note', student: 's1', note: 'x' }
    ]
    const undo = changes.map((c) => {
      const inverse = invertOp(state, c)
      applyOp(state, c)
      return inverse
    })
    for (const inverse of undo.reverse()) applyOp(state, inverse)
    expect(JSON.stringify([shape(state), [...state.students.values()].map((s) => ({ ...s, note: s.note || undefined }))])).toBe(before)
  })

  it('skips a half-written last line', () => {
    const text = JSON.stringify(alvarez[0]) + '\n' + JSON.stringify(alvarez[1]).slice(0, 20)
    expect(parseChangeFile(text)).toHaveLength(1)
  })
})
