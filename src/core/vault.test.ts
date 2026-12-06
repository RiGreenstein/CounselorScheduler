import { describe, expect, it } from 'vitest'
import { generateDemo } from './demo'
import { joinSchool, keyFor, newCode, open, seal, slug, splitSchool } from './vault'

describe('access codes', () => {
  it('makes codes that are easy to type and never repeat', () => {
    const codes = new Set(Array.from({ length: 200 }, newCode))
    expect(codes.size).toBe(200)
    for (const c of codes) expect(c).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/)
  })

  it('opens with the right code however it is typed, and with nothing else', async () => {
    const sealed = await seal(await keyFor('ABCD-EFGH-2345', 'school|Ms. Alvarez'), 'Davis, Riya has an IEP')
    expect(sealed).not.toContain('Davis')
    expect(await open(await keyFor(' abcd efgh 2345 ', 'school|Ms. Alvarez'), sealed)).toBe('Davis, Riya has an IEP')
    // wrong code, and the right code under another counselor's name
    await expect(open(await keyFor('ABCD-EFGH-2346', 'school|Ms. Alvarez'), sealed)).rejects.toThrow()
    await expect(open(await keyFor('ABCD-EFGH-2345', 'school|Mr. Chow'), sealed)).rejects.toThrow()
  })

  it('handles a whole caseload (large text) and tampering', async () => {
    const key = await keyFor(newCode(), 'salt')
    const big = JSON.stringify(generateDemo(1, 400))
    const sealed = await seal(key, big)
    expect(await open(key, sealed)).toBe(big)
    const flipped = sealed.slice(0, 40) + (sealed[40] === 'A' ? 'B' : 'A') + sealed.slice(41)
    await expect(open(key, flipped)).rejects.toThrow()
  })
})

describe('splitting a school by counselor', () => {
  const snap = generateDemo(1, 300)
  const { school, loads } = splitSchool(snap)

  it('keeps every student record out of the shared part', () => {
    const shared = JSON.stringify(school)
    expect(shared).not.toContain(snap.students[0].id)
    expect('students' in school).toBe(false)
  })

  it('puts each student, with their requests and classes, in exactly one caseload', () => {
    expect([...loads.keys()]).toEqual(school.settings.counselors)
    for (const [name, load] of loads) {
      const ids = new Set(load.students.map((s) => s.id))
      expect(load.students.every((s) => s.counselor === name)).toBe(true)
      expect(load.requests.every((r) => ids.has(r.student))).toBe(true)
      expect(load.enrollments.every((e) => ids.has(e.student))).toBe(true)
    }
    const back = joinSchool(school, loads.values())
    const byId = <T extends { student?: string; id?: string }>(list: T[]) => [...list].map((x) => JSON.stringify(x)).sort()
    expect(byId(back.students)).toEqual(byId(snap.students))
    expect(byId(back.requests)).toEqual(byId(snap.requests))
    expect(byId(back.enrollments)).toEqual(byId(snap.enrollments))
  })

  it('makes file-safe names', () => {
    expect(slug('Ms. Alvarez')).toBe('ms_alvarez')
    expect(slug('../..')).toBe('unknown')
  })
})
