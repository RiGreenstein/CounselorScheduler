// The one place screens read from and act through. Screens never touch files or the worker directly.
import { useSyncExternalStore } from 'react'
import { applyOp, buildState, invertOp, stampOp, type State } from '../core/changelog'
import type { BuildResult, Issue, IssueType, Op, OpBody, Section, Settings, Snapshot } from '../core/model'
import { checkAll, overCapSections } from '../core/rules'
import { fixToOps } from '../core/solver'
import { joinSchool, keyFor, LEAD, newCode, open, seal, slug, splitSchool, toBase64, type Caseload, type School } from '../core/vault'
import type { Api } from '../preload/index'

export { LEAD }

declare global {
  interface Window {
    /** Present in the desktop app; missing in a plain browser (demo only, nothing saved). */
    api?: Api
  }
}
const api = window.api

// In a plain browser the "school folder" is a Map in memory, so the demo runs the same code as the desktop
// app, encryption and sign-in included. It is gone when the page closes.
const memory = new Map<string, string>()
const disk: Pick<Api, 'readText' | 'writeText' | 'appendLine' | 'listDir'> = api ?? {
  readText: async (_f, rel) => memory.get(rel) ?? null,
  writeText: async (_f, rel, text) => void memory.set(rel, text),
  appendLine: async (_f, rel, line) => void memory.set(rel, (memory.get(rel) ?? '') + line + '\n'),
  listDir: async (_f, rel) => [...new Set([...memory.keys()].filter((k) => k.startsWith(rel + '/')).map((k) => k.slice(rel.length + 1).split('/')[0]))]
}
const read = (rel: string) => disk.readText(store.folder ?? '', rel)
const write = (rel: string, text: string) => disk.writeText(store.folder ?? '', rel, text)

export type Screen = 'home' | 'students' | 'student' | 'sections' | 'auto' | 'data' | 'settings'

export interface Route {
  screen: Screen
  /** Student screen: which student. */
  student?: string
  /** Students screen: starting filters. */
  q?: string
  issue?: IssueType
  status?: 'problems' | 'check' | 'ok' | 'all'
  /** Sections screen: course to open. */
  course?: string
}

export interface Store {
  /** null until a school is loaded. */
  state: State | null
  /** Issues per student id (every student has an entry). */
  issues: Map<string, Issue[]>
  overCap: { section: Section; fill: number }[]
  /** Every change replayed so far, for the caseloads this user can see. */
  ops: Op[]
  /** Who is signed in: a counselor's name or LEAD. Empty when nobody is. */
  user: string
  /** Signed in as the lead counselor: sees every caseload and can import. */
  lead: boolean
  /** A school exists here but nobody is signed in yet. */
  locked: boolean
  /** Counselor names at this school (not secret; shown on the sign-in screen). */
  names: string[]
  /** Caseload being looked at. A counselor's own name; for the lead, any counselor or '' for everyone. */
  me: string
  /** Shared school folder, or null for the in-memory demo. */
  folder: string | null
  route: Route
  /** Message shown while a long job runs. */
  busy: string | null
  progress: number | null
  toast: { text: string; error?: boolean; undo?: boolean } | null
  canUndo: boolean
  /** Result of the last Auto-schedule run, waiting to be applied or discarded. */
  lastBuild: BuildResult | null
  desktop: boolean
}

const store: Store = {
  state: null,
  issues: new Map(),
  overCap: [],
  ops: [],
  user: '',
  lead: false,
  locked: false,
  names: [],
  me: '',
  folder: null,
  route: (history.state as Route | null) ?? { screen: 'home' },
  busy: null,
  progress: null,
  toast: null,
  canUndo: false,
  lastBuild: null,
  desktop: !!api
}

let version = 0
const listeners = new Set<() => void>()
function emit(): void {
  version++
  listeners.forEach((l) => l())
}

/** Re-renders the calling component whenever anything in the store changes. */
export function useStore(): Store {
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => version
  )
  return store
}

const undoStack: OpBody[][] = []
/** Encrypted change lines not yet written to the school folder (a write failed). Retried on every save and poll. */
let unsaved: { file: string; lines: string[]; ids: string[] }[] = []

// ---- what this signed-in user holds (never shown on screen, never written unencrypted) ----
let school: School | null = null
let salt = ''
/** Caseload name -> its key. One entry for a counselor, every caseload for the lead. */
const keys = new Map<string, CryptoKey>()
/** Lead only: every access code, including the lead's own. */
let codes: Record<string, string> | null = null
/** Browser demo only: codes kept after sign-out so the sign-in screen can fill them in. */
let demoCodes: Record<string, string> = {}
const loads = new Map<string, Caseload>()
/** Seats taken in each class by caseloads this user cannot open: counts only, no names. */
let otherSeats: Record<string, number>[] = []
let seatsSeen = ''
const device = localStorage.getItem('cs.device') ?? Math.random().toString(36).slice(2, 8)
localStorage.setItem('cs.device', device)
let toastTimer: ReturnType<typeof setTimeout> | undefined

// ---- navigation and small state ----

export function go(route: Route): void {
  store.route = route
  history.pushState(route, '') // makes the Back button (and a reload) return to the right screen
  emit()
}

window.addEventListener('popstate', (e) => {
  store.route = (e.state as Route | null) ?? { screen: 'home' }
  emit()
})

export function toast(text: string, opts: { error?: boolean; undo?: boolean } = {}): void {
  clearTimeout(toastTimer)
  store.toast = { text, ...opts }
  emit()
  if (!opts.error) toastTimer = setTimeout(dismissToast, 6000)
}

export function dismissToast(): void {
  store.toast = null
  emit()
}

/** Lead only: choose whose caseload to look at ('' for everyone). */
export function setMe(name: string): void {
  if (!store.lead) return
  store.me = name
  emit()
}

/** Counselors whose students this user can see. */
export function counselors(): string[] {
  return store.lead ? store.names : store.user ? [store.user] : []
}

/** Lead only: every access code, lead first, to hand out. */
export function accessCodes(): { name: string; code: string }[] | null {
  if (!codes) return null
  return [LEAD, ...store.names].map((name) => ({ name, code: codes![name] }))
}

/** Browser demo only: the code for a name, so the pitch does not need a printed sheet. */
export function demoCode(name: string): string | undefined {
  return api ? undefined : demoCodes[name]
}

/** A "problem" is an error. Warnings alone are "to check" and never count as a problem. */
export function isProblem(issues: Issue[] | undefined): boolean {
  return !!issues?.some((i) => i.severity === 'error')
}

/** Student ids on the current counselor's caseload (everyone if no counselor is chosen). */
export function myStudents(): string[] {
  const s = store.state
  if (!s) return []
  const out: string[] = []
  for (const st of s.students.values()) if (!store.me || st.counselor === store.me) out.push(st.id)
  return out
}

function recheck(): void {
  const s = store.state!
  store.issues = checkAll(s)
  store.overCap = overCapSections(s)
}

/** Builds what is on screen from the caseloads this user holds plus other caseloads' seat counts. */
function rebuild(ops: Op[]): void {
  const state = buildState(joinSchool(school!, loads.values()), ops)
  for (const counts of otherSeats) for (const [id, n] of Object.entries(counts)) state.otherFill.set(id, (state.otherFill.get(id) ?? 0) + n)
  store.state = state
  store.ops = ops
  recheck()
}

// ---- background worker (demo generation and bulk scheduling) ----

function runWorker<T>(msg: object): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      if (e.data.kind === 'progress') {
        store.progress = e.data.done / e.data.total
        emit()
        return
      }
      worker.terminate()
      resolve(e.data.result)
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message))
    }
    worker.postMessage(msg)
  })
}

async function job<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  store.busy = label
  store.progress = null
  emit()
  try {
    return await fn()
  } catch (err) {
    toast(`${label} did not finish: ${(err as Error).message}`, { error: true })
    return undefined
  } finally {
    store.busy = null
    store.progress = null
    emit()
  }
}

// ---- school folder layout ----
// school.json            courses, classes, rules, counselor names. No student information.
// keys.json              the salt, and every access code encrypted under the lead's code.
// caseloads/<name>.enc   one counselor's students, requests and classes, encrypted under that counselor's code.
// changes/<import>/<caseload>/<who>-<computer>.jsonl   one encrypted change per line; one writer per file.
// seats/<name>.json      how many of that counselor's students are in each class: counts only.

const caseloadFile = (name: string) => `caseloads/${slug(name)}.enc`
const seatFile = (name: string) => `seats/${slug(name)}.json`
const changeDir = (name: string) => `changes/${school!.id}/${slug(name)}`
const changeFile = (name: string) => `${changeDir(name)}/${slug(store.user)}-${device}.jsonl`

/** Forgets everything decrypted. */
function lock(): void {
  keys.clear()
  loads.clear()
  codes = null
  otherSeats = []
  seatsSeen = ''
  unsaved = []
  undoStack.length = 0
  Object.assign(store, { state: null, issues: new Map(), overCap: [], ops: [], user: '', lead: false, me: '', canUndo: false, lastBuild: null })
}

/** Reads the shared, unencrypted part. False when the folder holds no school yet. */
async function readSchool(): Promise<boolean> {
  const text = await read('school.json')
  const keyFile = await read('keys.json')
  if (!text || !keyFile) {
    school = null
    store.names = []
    return false
  }
  school = JSON.parse(text) as School
  const settings = await read('settings.json')
  if (settings) school.settings = { ...school.settings, ...JSON.parse(settings) }
  salt = JSON.parse(keyFile).salt
  store.names = school.settings.counselors
  return true
}

async function readOps(): Promise<Op[]> {
  const byId = new Map<string, Op>()
  for (const [name, key] of keys) {
    const files = (await disk.listDir(store.folder ?? '', changeDir(name))).filter((f) => f.endsWith('.jsonl'))
    for (const f of files) {
      const lines = ((await read(`${changeDir(name)}/${f}`)) ?? '').split('\n').filter((l) => l.trim())
      const ops = await Promise.all(
        // A half-written last line (sync caught mid-append) fails to decrypt; it is picked up on the next read.
        lines.map((l) => open(key, l).then((t) => JSON.parse(t) as Op, () => null))
      )
      for (const op of ops) if (op) byId.set(op.id, op)
    }
  }
  return [...byId.values()]
}

/** Reads other caseloads' seat counts. True when they changed since the last read. */
async function readSeats(): Promise<boolean> {
  const texts = await Promise.all(store.names.filter((n) => !keys.has(n)).map((n) => read(seatFile(n))))
  const sig = texts.join('|')
  if (sig === seatsSeen) return false
  seatsSeen = sig
  otherSeats = texts.map((t) => (t ? JSON.parse(t) : {}))
  return true
}

/** Publishes how many seats these caseloads hold in each class, so other counselors see true seat counts. */
async function writeSeats(names: Iterable<string>): Promise<void> {
  const s = store.state
  if (!s) return
  const counts = new Map([...names].map((n) => [n, {} as Record<string, number>]))
  for (const st of s.students.values()) {
    const c = counts.get(st.counselor)
    if (c) for (const id of s.sched.get(st.id)!) c[id] = (c[id] ?? 0) + 1
  }
  for (const [name, c] of counts) await write(seatFile(name), JSON.stringify(c))
}

/**
 * Signs in with an access code. A counselor's code opens only that counselor's students; the lead's code
 * opens the list of every code, and through it every caseload.
 */
export async function signIn(name: string, code: string, remember = false, quiet = false): Promise<boolean> {
  const ok = await job('Signing in', async () => {
    lock()
    try {
      if (name === LEAD) {
        const all: Record<string, string> = JSON.parse(await open(await keyFor(code, salt + LEAD), JSON.parse((await read('keys.json'))!).lead))
        await Promise.all(store.names.map(async (n) => keys.set(n, await keyFor(all[n], salt + n))))
        codes = { ...all, [LEAD]: code.trim().toUpperCase() }
      } else {
        const key = await keyFor(code, salt + name)
        await open(key, (await read(caseloadFile(name))) ?? '')
        keys.set(name, key)
      }
    } catch {
      keys.clear()
      localStorage.removeItem('cs.session')
      if (!quiet) toast('That access code does not match that name. Check both and try again.', { error: true })
      return false
    }
    for (const [n, key] of keys) loads.set(n, JSON.parse(await open(key, (await read(caseloadFile(n)))!)))
    Object.assign(store, { user: name, lead: name === LEAD, me: name === LEAD ? '' : name, locked: false })
    await readSeats()
    rebuild(await readOps())
    // Remembering keeps the code on this computer for whoever uses this Windows or Mac account.
    if (remember && api) localStorage.setItem('cs.session', JSON.stringify({ folder: store.folder, name, code }))
    return true
  })
  return ok ?? false
}

export async function signOut(): Promise<void> {
  try {
    await flush()
  } catch {
    if (!confirm('Some changes could not be saved to the school folder yet. Sign out anyway and lose them?')) return
  }
  localStorage.removeItem('cs.session')
  lock()
  store.locked = await readSchool()
  go({ screen: 'home' }) // the next person starts on their own Home, not the screen the last one left open
}

/** Encrypts a school into the folder and signs the caller in as lead. Used by import and by the demo. */
async function writeSchool(snap: Snapshot): Promise<void> {
  const { school: shared, loads: split } = splitSchool(snap)
  // On a re-import the lead keeps the salt and everyone keeps their code; only new counselors get new ones.
  const old = codes ?? {}
  if (!codes) salt = toBase64(crypto.getRandomValues(new Uint8Array(16)))
  const all: Record<string, string> = {}
  for (const name of split.keys()) all[name] = old[name] ?? newCode()
  const leadCode = old[LEAD] ?? newCode()
  lock()
  await Promise.all([...split.keys()].map(async (n) => keys.set(n, await keyFor(all[n], salt + n))))
  await write('keys.json', JSON.stringify({ salt, lead: await seal(await keyFor(leadCode, salt + LEAD), JSON.stringify(all)) }))
  for (const [name, load] of split) {
    await write(caseloadFile(name), await seal(keys.get(name)!, JSON.stringify(load)))
    loads.set(name, load)
  }
  await write('school.json', JSON.stringify(shared)) // written last: a folder with school.json is complete
  school = shared
  codes = { ...all, [LEAD]: leadCode }
  if (!api) demoCodes = codes
  Object.assign(store, { names: shared.settings.counselors, user: LEAD, lead: true, me: '', locked: false })
  rebuild([])
  await writeSeats(split.keys())
}

/**
 * Loads the made-up school. In a browser it lives in memory only. With an EMPTY school folder open it is
 * saved there, so several counselors can try sharing before real data exists. It never replaces real data.
 */
export async function loadDemo(): Promise<void> {
  if (await read('school.json')) return store.folder ? openFolder(store.folder) : undefined
  await job('Building the demo school', async () => {
    const snap = await runWorker<Snapshot>({ kind: 'demo', seed: 1, size: 2700 })
    await writeSchool(snap)
    if (store.route.screen === 'data') store.route = { screen: 'home' }
  })
}

/** Opens a school folder. An empty folder is fine: the welcome screen offers Import or the demo school. */
export async function openFolder(folder: string): Promise<void> {
  if (!api) return
  await job('Opening the school folder', async () => {
    lock()
    store.folder = folder
    store.locked = await readSchool()
  })
  const saved = JSON.parse(localStorage.getItem('cs.session') ?? 'null')
  if (store.locked && saved?.folder === folder) await signIn(saved.name, saved.code, true, true)
}

export async function chooseFolder(): Promise<void> {
  const folder = await api?.pickFolder()
  if (folder) await openFolder(folder)
}

/** Called once at launch. */
export async function start(): Promise<void> {
  if (!api) return loadDemo()
  const folder = await api.lastFolder()
  if (folder) await openFolder(folder)
  setInterval(poll, 15000)
}

/** Picks up changes made on other computers, and other counselors' seat counts. */
async function poll(): Promise<void> {
  if (!store.state || store.busy) return
  try {
    await flush()
    const onDisk = await readOps()
    const known = new Set(onDisk.map((o) => o.id))
    const pending = new Set(unsaved.flatMap((u) => u.ids))
    // Keep my changes that have not reached the disk yet.
    const ops = [...onDisk, ...store.ops.filter((o) => !known.has(o.id) && pending.has(o.id))]
    const opsChanged = ops.length !== store.ops.length
    if (!(await readSeats()) && !opsChanged) return
    rebuild(ops)
    emit()
    // Someone else (the lead, or me on another computer) changed a caseload I hold: republish its seat counts.
    if (opsChanged) await writeSeats(keys.keys())
  } catch {
    // The folder is briefly unavailable (sync, network). Try again on the next tick.
  }
  // shortcut: a re-import or a rule change by the lead is only picked up at next sign-in; poll school.json if that becomes a problem
}

// ---- saving changes ----

async function flush(): Promise<void> {
  while (unsaved.length) {
    await disk.appendLine(store.folder ?? '', unsaved[0].file, unsaved[0].lines.join('\n'))
    unsaved.shift()
  }
}

async function record(bodies: OpBody[], undoable: boolean): Promise<void> {
  const s = store.state!
  // Each inverse is captured against the state its change sees; unshift puts them in undo order.
  const inverse: OpBody[] = []
  for (const b of bodies) {
    inverse.unshift(invertOp(s, b))
    applyOp(s, b)
  }
  if (undoable) undoStack.push(inverse)
  store.canUndo = undoStack.length > 0
  const stamped = bodies.map((b) => stampOp(b, store.user))
  store.ops.push(...stamped)
  recheck()
  emit()
  // Each change is encrypted with the key of the caseload its student belongs to.
  const byCaseload = new Map<string, Op[]>()
  for (const op of stamped) {
    const owner = s.students.get(op.student)?.counselor
    if (!owner || !keys.has(owner)) continue
    const list = byCaseload.get(owner)
    if (list) list.push(op)
    else byCaseload.set(owner, [op])
  }
  try {
    for (const [owner, ops] of byCaseload) {
      const lines = await Promise.all(ops.map((o) => seal(keys.get(owner)!, JSON.stringify(o))))
      unsaved.push({ file: changeFile(owner), lines, ids: ops.map((o) => o.id) })
    }
    await flush()
    await writeSeats(byCaseload.keys())
  } catch (err) {
    toast(`Changes are not saved to the school folder yet (${(err as Error).message}). Keep the app open; it will retry.`, { error: true })
  }
}

/** Applies changes, saves them to my change file, and makes them undoable. `done` is shown with an Undo button. */
export async function commit(bodies: OpBody[], done?: string): Promise<void> {
  const s = store.state
  if (!s || !bodies.length) return
  await record(bodies, true)
  if (done) toast(done, { undo: true })
}

export async function undo(): Promise<void> {
  const inverse = undoStack.pop()
  if (!inverse) return
  await record(inverse, false)
  toast('Change undone')
}

/** Lead only: the rules apply to the whole school. */
export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const s = store.state
  if (!s || !school || !store.lead) return
  s.snap.settings = school.settings = { ...s.snap.settings, ...patch }
  recheck()
  emit()
  await write('settings.json', JSON.stringify(s.snap.settings, null, 2))
}

/**
 * Replaces the school data with a fresh import. Only the lead can do this once a school exists; whoever
 * imports into an empty folder becomes the lead. Earlier change files stay on disk under the old import id.
 */
export async function saveSnapshot(snap: Snapshot): Promise<void> {
  if (school && !store.lead) return toast('Only the lead counselor can import school data.', { error: true })
  // Accommodations and counselor notes are entered here, not in Synergy, so carry them into the new import.
  const old = store.state
  if (old) {
    for (const st of snap.students) {
      const prev = old.students.get(st.id)
      if (!prev) continue
      if (!st.accommodations.length) st.accommodations = prev.accommodations
      if (!st.note) st.note = prev.note
    }
  }
  const done = await job('Saving the school data', async () => {
    await writeSchool(snap)
    return true
  })
  if (!done) return
  go({ screen: 'settings' })
  toast(`Imported ${snap.students.length.toLocaleString()} students and ${snap.sections.length.toLocaleString()} classes. Each counselor's access code is on this screen.`)
}

// ---- auto-schedule ----

export async function runBuild(studentIds: string[], fromScratch: boolean): Promise<void> {
  const s = store.state
  if (!s) return
  await job(`Scheduling ${studentIds.length.toLocaleString()} students`, async () => {
    store.lastBuild = await runWorker<BuildResult>({ kind: 'build', snap: s.snap, ops: store.ops, otherFill: [...s.otherFill], ids: studentIds, fromScratch })
  })
}

export async function applyBuild(): Promise<void> {
  const build = store.lastBuild
  if (!build) return
  store.lastBuild = null
  await commit(build.fixes.flatMap(fixToOps), `Updated ${build.fixes.length.toLocaleString()} schedules`)
}

export function discardBuild(): void {
  store.lastBuild = null
  emit()
}

// ---- files out ----

/** Saves text as a file: a save dialog in the desktop app, a download in the browser. */
export async function saveText(name: string, text: string): Promise<void> {
  if (api) {
    if (await api.saveFile(name, text)) toast(`Saved ${name}`)
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export function showFolder(): void {
  if (api && store.folder) api.showFolder(store.folder)
}
