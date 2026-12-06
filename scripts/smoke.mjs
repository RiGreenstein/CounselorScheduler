// End-to-end check of the real desktop app: launches it against a temporary school folder, puts the demo
// school there, fixes one student, confirms the change was written to the folder, then relaunches and
// confirms the fix is still there.
//   node scripts/smoke.mjs                 runs the build in ./out with the dev Electron
//   node scripts/smoke.mjs <path-to-exe>   runs a packaged app
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const PORT = 9333
const tmp = mkdtempSync(path.join(tmpdir(), 'cs-smoke-'))
const profile = path.join(tmp, 'profile')
const school = path.join(tmp, 'school')
mkdirSync(profile)
mkdirSync(school)
writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ folder: school }))

const packaged = process.argv[2]
const exe = packaged ?? createRequire(import.meta.url)('electron')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function launch() {
  const child = spawn(exe, [...(packaged ? [] : ['.']), `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500)
    try {
      target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page')
    } catch {}
  }
  if (!target) throw new Error('The app window never appeared')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let seq = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    pending.get(m.id)?.(m)
    pending.delete(m.id)
  }
  const evaluate = (expression) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, (m) => (m.result?.exceptionDetails ? reject(new Error(m.result.exceptionDetails.text)) : resolve(m.result?.result?.value)))
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
    })
  const text = () => evaluate('document.body.innerText')
  const waitFor = async (needle, what = needle) => {
    for (let i = 0; i < 80; i++) {
      const body = await text()
      if (body.includes(needle)) return body
      await sleep(250)
    }
    throw new Error(`Never saw "${what}". Screen says:\n${(await text()).slice(0, 600)}`)
  }
  const click = async (label) => {
    const ok = await evaluate(
      `(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})); if (b) b.click(); return !!b })()`
    )
    if (!ok) throw new Error(`No button "${label}". Screen says:\n${(await text()).slice(0, 600)}`)
  }
  const quit = async () => {
    ws.close()
    child.kill()
    await sleep(1500)
  }
  return { waitFor, click, quit }
}

const problemCount = (body) => Number(body.match(/([\d,]+) of your/)?.[1].replace(/,/g, ''))

let app = await launch()
try {
  await app.waitFor('This folder has no school data yet')
  await app.click('Put the demo school in this folder')
  const before = problemCount(await app.waitFor('have a schedule problem'))
  await app.click('Fix the next student')
  await app.waitFor('Apply this fix')
  await app.click('Apply this fix')
  await app.waitFor('Schedule updated')

  const dir = path.join(school, 'changes', 'demo-1')
  const lines = readdirSync(dir).flatMap((f) => readFileSync(path.join(dir, f), 'utf8').trim().split('\n'))
  if (!lines.length || !JSON.parse(lines[0]).by) throw new Error('No change was written to the school folder')

  await app.quit()
  app = await launch()
  const after = problemCount(await app.waitFor('have a schedule problem'))
  if (!(after < before)) throw new Error(`Fix did not survive a restart: ${before} problems before, ${after} after`)
  console.log(`PASS: ${before} -> ${after} problems on the caseload, ${lines.length} change lines saved in the school folder`)
} finally {
  await app.quit()
}
