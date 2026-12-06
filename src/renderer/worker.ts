// Long jobs run here so the window never freezes. One worker per job; see runWorker in store.ts.
import { buildState } from '../core/changelog'
import { generateDemo } from '../core/demo'
import { buildAll } from '../core/solver'

self.onmessage = (e: MessageEvent) => {
  const m = e.data
  if (m.kind === 'demo') {
    self.postMessage({ kind: 'done', result: generateDemo(m.seed, m.size) })
  } else if (m.kind === 'build') {
    const state = buildState(m.snap, m.ops)
    state.otherFill = new Map(m.otherFill) // seats held by students this user cannot see
    const result = buildAll(state, m.ids, {
      fromScratch: m.fromScratch,
      onProgress: (done, total) => self.postMessage({ kind: 'progress', done, total })
    })
    self.postMessage({ kind: 'done', result })
  }
}
