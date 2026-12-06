// Access codes and encryption. Each counselor's students are stored encrypted under a key made from that
// counselor's access code, so opening the shared folder directly shows nothing about other caseloads.
// Uses only the platform's WebCrypto (PBKDF2 + AES-GCM); works in the app, the browser and tests.
import type { Enrollment, Request, Snapshot, Student } from './model'

/** Sign-in name of the person who imports data and can see every caseload. */
export const LEAD = 'Lead counselor'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no I, L, O, 0 or 1: easy to read aloud and type
const ITERATIONS = 300_000
const text = new TextEncoder()

/** A fresh access code like "K7QM-2XHP-9RTB" (about 59 bits of randomness). */
export function newCode(): string {
  const out: string[] = []
  while (out.length < 12) {
    // Bytes of 248 and above are thrown away so every character is equally likely.
    for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 12) out.push(ALPHABET[b % 31])
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4, 8).join('')}-${out.slice(8).join('')}`
}

/** Typing is forgiving: case, spaces and dashes do not matter. */
const cleanCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** The encryption key for one person. `salt` is the school's salt plus the person's name. */
export async function keyFor(code: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', text.encode(cleanCode(code)), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Encrypts text. The result is one line of base64, safe to store as a file or as a line in a file. */
export async function seal(key: CryptoKey, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text.encode(plain)))
  const out = new Uint8Array(12 + body.length)
  out.set(iv)
  out.set(body, 12)
  return toBase64(out)
}

/** Decrypts text from `seal`. Throws if the key (the access code) is wrong or the data was altered. */
export async function open(key: CryptoKey, sealed: string): Promise<string> {
  const bytes = fromBase64(sealed.trim())
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12))
  return new TextDecoder().decode(plain)
}

/** File-name-safe form of a counselor name. */
export const slug = (name: string): string => name.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase() || 'unknown'

/** One counselor's students and everything about them. This is what gets encrypted. */
export interface Caseload {
  students: Student[]
  requests: Request[]
  enrollments: Enrollment[]
}

/** The part of a school everyone may read: courses, classes, rules. No student information. */
export type School = Omit<Snapshot, 'students' | 'requests' | 'enrollments'>

export function splitSchool(snap: Snapshot): { school: School; loads: Map<string, Caseload> } {
  const { students, requests, enrollments, ...rest } = snap
  const names = [...new Set([...snap.settings.counselors, ...students.map((s) => s.counselor)])].sort()
  const loads = new Map<string, Caseload>(names.map((n) => [n, { students: [], requests: [], enrollments: [] }]))
  const owner = new Map<string, Caseload>()
  for (const s of students) {
    const load = loads.get(s.counselor)!
    load.students.push(s)
    owner.set(s.id, load)
  }
  for (const r of requests) owner.get(r.student)?.requests.push(r)
  for (const e of enrollments) owner.get(e.student)?.enrollments.push(e)
  return { school: { ...rest, settings: { ...snap.settings, counselors: names } }, loads }
}

export function joinSchool(school: School, loads: Iterable<Caseload>): Snapshot {
  const all = [...loads]
  return {
    ...school,
    students: all.flatMap((l) => l.students),
    requests: all.flatMap((l) => l.requests),
    enrollments: all.flatMap((l) => l.enrollments)
  }
}
