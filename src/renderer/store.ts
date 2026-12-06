// The one place screens read from and act through. Screens never touch files or the worker directly.
import { useSyncExternalStore } from 'react'
import { applyOp, buildState, invertOp, parseChangeFile, stampOp, type State } from '../core/changelog'
import type { BuildResult, Issue, IssueType, Op, OpBody, Section, Settings, Snapshot } from '../core/model'
import { checkAll, overCapSections } from '../core/rules'
import { fixToOps } from '../core/solver'
import type { Api } from '../preload/index'

declare global {
  interface Window {
    /** Present in the desktop app; missing in a plain browser (demo only, nothing saved). */
    api?: Api
  }
}
const api = window.api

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
  /** Every change replayed so far, all counselors. */
  ops: Op[]
  /** Counselor using this computer. */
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
  me: localStorage.getItem('cs.me') ?? '',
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
/** Change lines not yet written to the school folder (a write failed). Retried on every save and poll. */
let unsaved: string[] = []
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

export function setMe(name: string): void {
  store.me = name
  localStorage.setItem('cs.me', name)
  emit()
}

/** Counselor names: from settings, else whoever appears on student records. */
export function counselors(): string[] {
  const s = store.state
  if (!s) return []
  if (s.snap.settings.counselors.length) return s.snap.settings.counselors
  return [...new Set(s.snap.students.map((st) => st.counselor))].sort()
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

function setSchool(snap: Snapshot, ops: Op[], folder: string | null): void {
  store.state = buildState(snap, ops)
  store.ops = ops
  store.folder = folder
  store.lastBuild = null
  undoStack.length = 0
  store.canUndo = false
  recheck()
  const names = counselors()
  if (!names.includes(store.me)) setMe(names[0] ?? '')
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

// ---- loading ----

/**
 * Loads the made-up school. With no folder it lives in memory only. With an EMPTY school folder open it is
 * saved there, so several counselors can try sharing before real data exists. It never replaces real data.
 */
export async function loadDemo(): Promise<void> {
  const folder = store.folder
  if (api && folder && (await api.readText(folder, 'snapshot.json'))) return openFolder(folder)
  await job('Building the demo school', async () => {
    const snap = await runWorker<Snapshot>({ kind: 'demo', seed: 1, size: 2700 })
    if (api && folder) await api.writeText(folder, 'snapshot.json', JSON.stringify(snap))
    setSchool(snap, [], folder)
    if (store.route.screen === 'data') store.route = { screen: 'home' }
  })
}

const changeDir = (snapId: string) => `changes/${snapId}`
const myFile = (snapId: string) => `${changeDir(snapId)}/${(store.me || 'unknown').replace(/[^a-z0-9]+/gi, '_')}.jsonl`

async function readOps(folder: string, snapId: string): Promise<Op[]> {
  const files = (await api!.listDir(folder, changeDir(snapId))).filter((f) => f.endsWith('.jsonl'))
  const texts = await Promise.all(files.map((f) => api!.readText(folder, `${changeDir(snapId)}/${f}`)))
  return texts.flatMap((t) => parseChangeFile(t ?? ''))
}

/** Opens a school folder. An empty folder is fine: the welcome screen offers Import or the demo school. */
export async function openFolder(folder: string): Promise<void> {
  if (!api) return
  await job('Opening the school folder', async () => {
    const text = await api.readText(folder, 'snapshot.json')
    if (!text) {
      store.state = null
      store.folder = folder
      store.route = { screen: 'home' }
      return
    }
    const snap: Snapshot = JSON.parse(text)
    const settings = await api.readText(folder, 'settings.json')
    if (settings) snap.settings = { ...snap.settings, ...JSON.parse(settings) }
    setSchool(snap, await readOps(folder, snap.id), folder)
    if (store.route.screen === 'data') store.route = { screen: 'home' }
  })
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

/** Picks up other counselors' changes. */
async function poll(): Promise<void> {
  const s = store.state
  if (!api || !store.folder || !s || store.busy) return
  try {
    await flushUnsaved()
    const disk = await readOps(store.folder, s.snap.id)
    const known = new Set(disk.map((o) => o.id))
    // Keep my changes that have not reached the disk yet.
    const ops = [...disk, ...store.ops.filter((o) => !known.has(o.id) && unsaved.some((l) => l.includes(o.id)))]
    if (ops.length === store.ops.length) return
    store.state = buildState(s.snap, ops)
    store.ops = ops
    recheck()
    emit()
  } catch {
    // The folder is briefly unavailable (sync, network). Try again on the next tick.
  }
  // shortcut: a re-import by another counselor (new snapshot.json) is only picked up at next launch; poll snapshot id if imports become frequent
}

// ---- saving changes ----

async function flushUnsaved(): Promise<void> {
  const s = store.state
  if (!api || !store.folder || !s || !unsaved.length) return
  const lines = unsaved
  unsaved = []
  try {
    await api.appendLine(store.folder, myFile(s.snap.id), lines.join('\n'))
  } catch (err) {
    unsaved = [...lines, ...unsaved]
    throw err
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
  const stamped = bodies.map((b) => stampOp(b, store.me))
  store.ops.push(...stamped)
  recheck()
  emit()
  if (!store.folder) return
  unsaved.push(...stamped.map((o) => JSON.stringify(o)))
  try {
    await flushUnsaved()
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

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const s = store.state
  if (!s) return
  s.snap.settings = { ...s.snap.settings, ...patch }
  recheck()
  emit()
  if (api && store.folder) await api.writeText(store.folder, 'settings.json', JSON.stringify(s.snap.settings, null, 2))
}

/** Replaces the school data with a fresh import. Earlier change files are kept on disk under the old snapshot id. */
export async function saveSnapshot(snap: Snapshot): Promise<void> {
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
  if (api && store.folder) await api.writeText(store.folder, 'snapshot.json', JSON.stringify(snap))
  setSchool(snap, [], store.folder)
  go({ screen: 'home' })
  toast(`Imported ${snap.students.length.toLocaleString()} students and ${snap.sections.length.toLocaleString()} classes`)
}

// ---- auto-schedule ----

export async function runBuild(studentIds: string[], fromScratch: boolean): Promise<void> {
  const s = store.state
  if (!s) return
  await job(`Scheduling ${studentIds.length.toLocaleString()} students`, async () => {
    store.lastBuild = await runWorker<BuildResult>({ kind: 'build', snap: s.snap, ops: store.ops, ids: studentIds, fromScratch })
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
