#!/usr/bin/env node
// Browser self-test for offline mode against the PRODUCTION build (the service worker only matters there).
// Usage: npm run build && node scripts/browser-selftest-offline.mjs      (starts `vite preview` on :4174 itself)
// Steps: 1 online: Submit a C++ lesson (caches the compiler and Monaco), 2 offline reload: shell + editor load,
//        3 offline Run and Submit pass, 4 offline Rust Run shows the offline card and sends nothing,
//        5 sign-in controls are disabled offline, 6 a new build version: "New version available" bar, Reload applies it.
// Not covered here: the online event running a sync pass. That needs a build with an API; tests/online.test.mjs covers it.
// "Offline" is real for the worker: the preview server is stopped. CDP offline emulation makes navigator.onLine false.
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LESSONS } from '../src/data/cpp-learn/index.js'
import { LESSONS as RUST } from '../src/data/rust/index.js'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DBG = 9383, PORT = 4174, BASE = `http://localhost:${PORT}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : '\n      ' + detail}`); if (!ok) failures.push(name) }

const SW = 'dist/coi-serviceworker.js', SW_BAK = join(mkdtempSync(join(tmpdir(), 'off-sw-')), 'sw.bak')
copyFileSync(SW, SW_BAK)
let preview = null
const startPreview = async () => {
  preview = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
  for (let i = 0; i < 30; i++) { try { await fetch(BASE); return } catch { await sleep(300) } }
  throw new Error('preview did not start')
}
const stopPreview = async () => { preview?.kill(); preview = null; await sleep(500) }
await startPreview()
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'off-chrome-'))}`,
  '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' })
const stop = code => { copyFileSync(SW_BAK, SW); preview?.kill(); chrome.kill(); process.exit(code) }

let page
for (let i = 0; i < 20 && !page; i++) {
  try { page = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find(p => p.type === 'page') } catch { /* not up yet */ }
  if (!page) await sleep(1000)
}
if (!page) { console.error('Could not reach Chrome'); stop(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r => (ws.onopen = r))
let nid = 0
const requests = []
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url) })
const send = (method, params = {}) => new Promise(resolve => {
  const mine = ++nid
  const on = e => { const m = JSON.parse(e.data); if (m.id === mine) { clearTimeout(t); ws.removeEventListener('message', on); resolve(m.result) } }
  const t = setTimeout(() => { ws.removeEventListener('message', on); resolve(undefined) }, 15000)   // a reloading page never answers
  ws.addEventListener('message', on)
  ws.send(JSON.stringify({ id: mine, method, params }))
})
const ev = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))?.result?.value
const nav = async url => { await send('Page.navigate', { url }); await sleep(1500) }
async function waitFor(expr, ms = 30000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await ev(expr)) return true; await sleep(300) }
  return false
}
const click = sel => ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); b?.click(); return !!b })()`)
const clickText = (sel, text) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.includes(${JSON.stringify(text)})); b?.click(); return !!b })()`)
const offline = off => send('Network.emulateNetworkConditions', { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
await send('Network.enable')

const sum = LESSONS.find(l => l.kind === 'program')
const rust = RUST.find(l => l.kind === 'fix' || l.kind === 'implement')
const SEED = { 'dsa-onboarded': '1', 'dsa-cpp-path': 'learn', 'dsa-track': 'cpp', 'dsa-cpp-learn': { last: sum.id, lessons: { [sum.id]: { code: sum.solution } } } }
const seed = entries => ev(`localStorage.clear(); ${Object.entries(entries).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`).join(';')}; 0`)
const passed = id => ev(`!!JSON.parse(localStorage.getItem('dsa-cpp-learn') ?? '{}').lessons?.['${id}']?.passedAt`)
const shellUp = () => waitFor(`!!document.querySelector('.drawer') && !!document.querySelector('.monaco-editor')`, 40000)

try {
  // ---- 1 online: first visit installs the worker (one reload), then Submit caches the compiler ----
  await nav(`${BASE}/`)
  await seed(SEED)
  await nav(`${BASE}/`)
  check('1. the worker takes control and the page is cross-origin isolated', await waitFor(`!!navigator.serviceWorker.controller && crossOriginIsolated`, 30000))
  check('1. shell and editor load online', await shellUp())
  check('1. the build version is stamped into the worker', /VERSION = '[0-9a-f]{16}'/.test(await ev(`fetch('/coi-serviceworker.js').then(r => r.text())`)))
  check('1. the app files are precached', await waitFor(`caches.keys().then(async ks => { const k = ks.find(n => n.startsWith('dsa-app-')); return !!k && !!(await (await caches.open(k)).match('/index.html')) })`, 20000))
  await waitFor(`!!document.querySelector('.ed-h .btn.fill')`)
  check('1. Submit button reads "Submit"', await ev(`document.querySelector('.ed-h .btn.fill')?.textContent.startsWith('Submit') ?? false`))
  await clickText('.ed-h .btn.fill', 'Submit')
  check('1. online Submit passes (compiler cached as a side effect)', await waitFor(`!!JSON.parse(localStorage.getItem('dsa-cpp-learn') ?? '{}').lessons?.['${sum.id}']?.passedAt`, 120000))
  const cached = JSON.parse(await ev(`caches.keys().then(ks => caches.open(ks.find(n => n.startsWith('dsa-runtime-')))).then(c => c.keys()).then(ks => JSON.stringify(ks.map(k => k.url)))`) ?? '[]')
  check('1. runtime cache has the compiler files', ['/wasm-clang/clang', '/wasm-clang/lld', '/wasm-clang/sysroot.tar', '/wasm-clang/worker.js'].every(p => cached.some(u => u.endsWith(p))), cached.join('\n      '))
  check('1. runtime cache has Monaco from the pinned CDN path', cached.some(u => u.includes('cdn.jsdelivr.net/npm/monaco-editor@0.55.1/min/vs/')), `${cached.length} entries`)

  // ---- 2 offline: stop the server, go offline, reload ----
  await stopPreview(); await offline(true)
  await seed({ ...SEED, 'dsa-cpp-learn': { last: sum.id, lessons: { [sum.id]: { code: sum.solution } } } })
  requests.length = 0
  await nav(`${BASE}/`)
  check('2. offline: navigator.onLine is false', (await ev('navigator.onLine')) === false, await ev('location.href + " | " + document.title + " | " + document.body?.innerText.slice(0, 200)'))
  check('2. offline reload: shell and editor appear', await shellUp())
  check('2. offline reload: still cross-origin isolated', await ev('crossOriginIsolated'))

  // ---- 3 offline Run and Submit ----
  await waitFor(`!!document.querySelector('.ed-h .btn.fill')`)
  await clickText('.ed-h .btn.text', 'Run')
  check('3. offline Run shows output', await waitFor(`!!document.querySelector('.fold.open .res') && !/Does not compile/.test(document.querySelector('.fold.open .res').textContent)`, 120000), await ev(`document.querySelector('.fold.open .res')?.textContent ?? ''`))
  await seed({ ...SEED, 'dsa-cpp-learn': { last: sum.id, lessons: { [sum.id]: { code: sum.solution } } } })
  await nav(`${BASE}/`); await shellUp(); await waitFor(`!!document.querySelector('.ed-h .btn.fill')`)
  await clickText('.ed-h .btn.fill', 'Submit')
  check('3. offline Submit passes', await waitFor(`!!JSON.parse(localStorage.getItem('dsa-cpp-learn') ?? '{}').lessons?.['${sum.id}']?.passedAt`, 120000), await ev(`document.querySelector('.fold.open .res')?.textContent ?? ''`))

  // ---- 4 offline Rust ----
  await seed({ 'dsa-onboarded': '1', 'dsa-track': 'rust', 'dsa-rust': { last: rust.id, lessons: {} } })
  await nav(`${BASE}/`); await waitFor(`!!document.querySelector('.fnd.rs .ed-h .btn.text')`, 30000)
  check('4. Rust header shows an Offline chip', await ev(`!!document.querySelector('.fnd.rs .offchip')`))
  requests.length = 0
  await clickText('.ed-h .btn.text', 'Run')
  check('4. Rust Run shows the offline card at once', await waitFor(`/You're offline\\. Rust code runs on the Rust Playground/.test(document.querySelector('.rres')?.textContent ?? '')`, 5000), await ev(`document.querySelector('.rres')?.textContent ?? ''`))
  await clickText('.ed-h .btn.fill', 'Submit')
  await sleep(500)
  check('4. no request went to the Rust Playground', !requests.some(u => u.includes('play.rust-lang.org')), requests.join('\n      '))

  // ---- 5 sign-in is disabled offline (no API in this build, so check the hook that drives it) ----
  check('5. useOnline source is wired to the Settings and onboarding sign-in buttons', ['src/settings/SyncSection.jsx', 'src/onboarding/steps.jsx'].every(f => /useOnline\(\)/.test(readFileSync(f, 'utf8')) && /Sign in needs a connection/.test(readFileSync(f, 'utf8'))))

  // ---- 6 back online, a new build is published: the update bar ----
  await offline(false); await startPreview()
  await seed({ 'dsa-onboarded': '1', 'dsa-track': 'cpp', 'dsa-cpp-path': 'learn' })
  await nav(`${BASE}/`); await shellUp()
  check('6. no update bar on a current build', !(await ev(`!!document.querySelector('.upd')`)))
  writeFileSync(SW, readFileSync(SW_BAK, 'utf8').replace(/VERSION = '[0-9a-f]{16}'/, "VERSION = 'ffffffffffffffff'"))   // "deploy" a new version
  await ev(`navigator.serviceWorker.getRegistration().then(r => r.update())`)
  check('6. a waiting worker shows "New version available"', await waitFor(`/New version available/.test(document.querySelector('.upd')?.textContent ?? '')`, 20000))
  const oldCtl = await ev(`navigator.serviceWorker.controller?.scriptURL`)
  await click('.upd .btn')
  check('6. Reload applies it: the bar goes away and the new worker controls the page', await waitFor(`!document.querySelector('.upd') && !!document.querySelector('.drawer')`, 20000) && !!oldCtl
    && await waitFor(`navigator.serviceWorker.controller?.state === 'activated'`, 10000))
  check('6. the new version is the active worker', (await ev(`fetch('/coi-serviceworker.js').then(r => r.text())`)).includes('ffffffffffffffff'))
  // Deployed while the page loads: the new worker is installing as the app mounts. The bar must still appear, with no extra reload.
  writeFileSync(SW, readFileSync(SW_BAK, 'utf8').replace(/VERSION = '[0-9a-f]{16}'/, "VERSION = 'eeeeeeeeeeeeeeee'"))
  await nav(`${BASE}/`); await shellUp()
  check('6. new build found during page load: the bar appears in the same visit', await waitFor(`/New version available/.test(document.querySelector('.upd')?.textContent ?? '')`, 20000))
} catch (e) {
  check('self-test ran without throwing', false, String(e?.stack ?? e))
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nall passed')
stop(failures.length ? 1 : 0)
