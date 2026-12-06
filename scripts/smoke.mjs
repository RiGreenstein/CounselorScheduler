// End-to-end check of the real desktop app against a temporary school folder: the lead creates the demo
// school, nothing about students is readable on disk, a counselor signs in with their access code and sees
// only their caseload, a fix is saved encrypted, survives a restart, and shows up for the lead.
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
const schoolDir = path.join(tmp, 'school')
mkdirSync(profile)
mkdirSync(schoolDir)
writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ folder: schoolDir }))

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
  // Sets a React-controlled field the way typing or choosing would.
  const fill = (selector, value) =>
    evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })()`
    )
  const signIn = async (name, code) => {
    await waitFor('Who is signing in?')
    await fill('select', name)
    await fill('input[type=password]', code)
    await click('Sign in')
  }
  const quit = async () => {
    ws.close()
    child.kill()
    await sleep(1500)
  }
  return { waitFor, click, signIn, quit }
}

const problemCount = (body) => Number(body.match(/([\d,]+) of (?:your|the)/)?.[1].replace(/,/g, ''))
const fail = (msg) => {
  throw new Error(msg)
}
const allFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]))

let app = await launch()
try {
  // The lead puts the demo school in an empty shared folder and reads off the access codes.
  await app.waitFor('This folder has no school data yet')
  await app.click('Put the demo school in this folder')
  const school = problemCount(await app.waitFor('have a schedule problem'))
  await app.click('Settings')
  await app.click('Show access codes')
  const sheet = await app.waitFor('Hide access codes')
  const codeOf = (name) => sheet.match(new RegExp(name.replace('.', '\\.') + '\\s+([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})'))?.[1] ?? fail(`No access code shown for ${name}`)
  const leadCode = codeOf('Lead counselor')
  const alvarez = codeOf('Ms. Alvarez')

  // Nothing readable about students is on disk. Only patterns that cannot occur by chance in base64 ciphertext.
  for (const f of allFiles(schoolDir)) {
    const text = readFileSync(f, 'utf8')
    if (/"last"|"first"|"accommodations"|"athlete"|504 plan/.test(text)) fail(`Student information is readable in ${path.relative(schoolDir, f)}`)
  }

  // A counselor cannot get in with a wrong code, and with the right one sees only their own caseload.
  await app.click('Sign out')
  await app.signIn('Ms. Alvarez', leadCode)
  await app.waitFor('does not match')
  await app.signIn('Ms. Alvarez', alvarez)
  const before = problemCount(await app.waitFor('of your 450 students'))
  await app.click('Fix the next student')
  await app.waitFor('Apply this fix')
  await app.click('Apply this fix')
  await app.waitFor('Schedule updated')
  await sleep(500)

  const changes = allFiles(path.join(schoolDir, 'changes')).filter((f) => f.includes('ms_alvarez'))
  const lines = changes.flatMap((f) => readFileSync(f, 'utf8').trim().split('\n'))
  if (!lines.length) fail('No change was written to the school folder')
  if (lines.some((l) => l.includes('{') || l.includes('student'))) fail('A change was written unencrypted')

  // The fix survives a restart, a restart asks for the code again, and the lead sees it too.
  await app.quit()
  app = await launch()
  await app.signIn('Ms. Alvarez', alvarez)
  const after = problemCount(await app.waitFor('of your 450 students'))
  if (after !== before - 1) fail(`Fix did not survive a restart: ${before} problems before, ${after} after`)
  await app.click('Sign out')
  await app.signIn('Lead counselor', leadCode)
  const schoolAfter = problemCount(await app.waitFor('of the 2,700 students'))
  if (schoolAfter !== school - 1) fail(`The lead does not see the counselor's fix: ${school} before, ${schoolAfter} after`)
  console.log(`PASS: caseload ${before} -> ${after}, school ${school} -> ${schoolAfter}; ${lines.length} encrypted change lines; no student data readable on disk`)
} finally {
  await app.quit()
}
