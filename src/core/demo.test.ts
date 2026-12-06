import { describe, expect, it } from 'vitest'
import { buildState } from './changelog'
import { generateDemo } from './demo'
import { ISSUE_LABELS, type IssueType } from './model'
import { checkAll, overCapSections } from './rules'
import { buildAll, suggestFixes } from './solver'

describe('demo school', () => {
  const t0 = performance.now()
  const snap = generateDemo(1, 2700)
  const ms = performance.now() - t0
  const state = buildState(snap)
  const issues = checkAll(state)
  const hasError = (list: { severity: string }[]) => list.some((i) => i.severity === 'error')
  const broken = [...issues].filter(([, list]) => hasError(list)).map(([id]) => id)

  it('is the full-size school, built quickly, with about half the schedules broken', () => {
    const byType = new Map<string, number>()
    for (const list of issues.values()) for (const t of new Set(list.map((i) => i.type))) byType.set(t, (byType.get(t) ?? 0) + 1)
    console.log(
      `demo: ${Math.round(ms)} ms, ${snap.sections.length} sections, ${broken.length} students with problems, ${overCapSections(state).length} sections over cap\n` +
        [...byType].sort((a, b) => b[1] - a[1]).map(([t, n]) => `  ${n}  ${ISSUE_LABELS[t as IssueType]}`).join('\n')
    )
    expect(snap.students).toHaveLength(2700)
    expect(new Set(snap.students.map((s) => s.counselor)).size).toBe(6)
    expect(broken.length / 2700).toBeGreaterThan(0.45)
    expect(broken.length / 2700).toBeLessThan(0.6)
    expect(ms).toBeLessThan(20000)
  })

  it('is the same school every time', () => {
    expect(generateDemo(1, 300)).toEqual(generateDemo(1, 300))
  })

  it('shows every reported problem type', () => {
    const seen = new Set([...issues.values()].flat().map((i) => i.type))
    for (const t of ['conflict', 'duplicate', 'underload', 'notScheduled', 'wrongLevel', 'lunch', 'seventhOff', 'accommodation'] as const) {
      expect(seen, t).toContain(t)
    }
  })

  it('offers a one-click fix for most broken students', () => {
    const sample = broken.slice(0, 200)
    const fixable = sample.filter((id) => suggestFixes(state, id, 1).length > 0)
    expect(fixable.length / sample.length).toBeGreaterThan(0.75)
  })

  it('Fix All clears most problems without creating conflicts or over-filling classes', () => {
    const before = overCapSections(state).length
    const result = buildAll(state, broken)
    const after = checkAll(state)
    const still = [...after.values()].filter(hasError).length
    const conflicts = [...after.values()].flat().filter((i) => i.type === 'conflict').length
    console.log(`fix all: ${broken.length} -> ${still} students with problems, ${result.fixes.length} schedules changed, ${result.demand.length} courses short of seats`)
    expect(conflicts).toBe(0)
    expect(still).toBeLessThan(broken.length * 0.2)
    expect(overCapSections(state).length).toBeLessThanOrEqual(before)
  })
})
