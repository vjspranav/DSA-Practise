#!/usr/bin/env node
// Browser self-test for the drawer track row and its grouped menu, headless Chrome over CDP.
// Usage: node scripts/browser-selftest-shell.mjs
// Uses the dev server already on :5173 when there is one, otherwise starts its own on :5197.
// Also: accounts and sync against a fake of the real API (CDP Fetch interception; a second dev server on :5198 built with VITE_API_URL=/fakeapi).
// Cases: onboarding (first visit, skip, multi pick, single pick, found progress, start fresh, reload), existing user, menu switches, rust, hidden track, problems, hover is not selection, keyboard and outside click.
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STAGES } from '../src/data/cpp-learn/index.js'
import { createFakeApi } from './lib/fake-api.mjs'
import { LESSONS as REVISE } from '../src/data/foundations/index.js'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DBG = 9381
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : '\n      ' + detail}`); if (!ok) failures.push(name) }

let BASE = 'http://localhost:5173', vite = null, vite2 = null
try { await fetch(BASE) } catch { BASE = 'http://localhost:5197'; vite = spawn('npx', ['vite', '--port', '5197', '--strictPort'], { stdio: 'ignore' }); await sleep(4000) }
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'sh-chrome-'))}`,
  '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' })
const stop = code => { vite?.kill(); vite2?.kill(); chrome.kill(); process.exit(code) }

let page
for (let i = 0; i < 20 && !page; i++) {
  try { page = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find(p => p.type === 'page') } catch { /* not up yet */ }
  if (!page) await sleep(1000)
}
if (!page) { console.error('Could not reach Chrome'); stop(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r => (ws.onopen = r))
let nid = 0
const send = (method, params = {}) => new Promise(resolve => {
  const mine = ++nid
  const on = e => { const m = JSON.parse(e.data); if (m.id === mine) { clearTimeout(t); ws.removeEventListener('message', on); resolve(m.result) } }
  // A page that reloads mid-call never answers; give up on that call instead of hanging the run.
  const t = setTimeout(() => { ws.removeEventListener('message', on); resolve(undefined) }, 10000)
  ws.addEventListener('message', on)
  ws.send(JSON.stringify({ id: mine, method, params }))
})
const ev = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))?.result?.value
const nav = async url => { await send('Page.navigate', { url }); await sleep(1500) }
async function waitFor(expr, ms = 15000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await ev(expr)) return true; await sleep(250) }
  return false
}
async function openWith(entries) {
  await nav(`${BASE}/?blank`)
  entries = { 'dsa-onboarded': '1', ...entries }   // without this key onboarding covers the app (its own cases use obOpen)
  await ev(`localStorage.clear(); ${Object.entries(entries).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`).join(';')}; 0`)
  await nav(`${BASE}/`)
  await waitFor(`!!document.querySelector('.drawer')`)
}
const store = key => ev(`localStorage.getItem(${JSON.stringify(key)})`)
const rowText = () => ev(`document.querySelector('.trkwrap .tr')?.textContent ?? null`)
const menuOpen = () => ev(`document.querySelector('.tmenu')?.classList.contains('open') ?? false`)
const openMenu = async () => { await ev(`document.querySelector('.trkwrap .tr')?.click()`); await sleep(450) }
const click = sel => ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); b?.click(); return !!b })()`)
const groups = () => ev(`[...document.querySelectorAll('.tmenu .tg b')].map(b => b.textContent)`)
const key = async k => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39 }[k] }) }

const settingsOf = async () => JSON.parse((await store('dsa-settings')) ?? '{}')
const REVISE_PASSED = { lessons: Object.fromEntries(REVISE.slice(0, 3).map(l => [l.id, { passedAt: 1700000000000 }])), last: REVISE[3].id, open: {} }
const stageOne = STAGES[0].name


// ---- onboarding ----
const obOpen = async (entries = {}) => {
  await nav(`${BASE}/?blank`)
  await ev(`localStorage.clear(); ${Object.entries(entries).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`).join(';')}; 0`)
  await nav(`${BASE}/`)
  await waitFor(`!!document.querySelector('.fnd.ob')`, 10000)
  await sleep(500)
}
const obText = () => ev(`document.querySelector('.fnd.ob .ob-body')?.textContent ?? ''`)
const obHead = () => ev(`document.querySelector('.fnd.ob .ob-body h2')?.textContent ?? ''`)
const obCard = label => ev(`[...document.querySelectorAll('.fnd.ob .ob-gc')].find(b => b.textContent.includes(${JSON.stringify(label)}))?.click()`).then(() => sleep(250))
const obBtn = label => ev(`[...document.querySelectorAll('.fnd.ob button')].find(b => b.textContent.includes(${JSON.stringify(label)}) && !b.disabled)?.click()`).then(() => sleep(450))
const obPick = label => ev(`[...document.querySelectorAll('.fnd.ob [role=radio]')].find(b => b.textContent.includes(${JSON.stringify(label)}))?.click()`).then(() => sleep(300))
const dlDir = mkdtempSync(join(tmpdir(), 'sh-dl-'))
let dlDone = 0
ws.addEventListener('message', e => { try { const m = JSON.parse(e.data); if (m.method === 'Browser.downloadProgress' && m.params?.state === 'completed') dlDone++ } catch { /* not json */ } })
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true })
const REVISE_50 = { lessons: Object.fromEntries(REVISE.slice(0, 50).map(l => [l.id, { passedAt: 1700000000000 }])), last: REVISE[50].id, open: {} }

// ONLY=account skips everything before the accounts and sync section (fast iteration)
const ONLY = process.env.ONLY ?? ''
if (!ONLY) {
await obOpen()
check('first visit: the welcome heading shows', await ev(`document.querySelector('.fnd.ob h1')?.textContent`) === "Welcome. Let's set things up.")
check('first visit: four steps listed, the first current, Next disabled', await ev(`document.querySelectorAll('.ob-steps li').length === 4 && document.querySelector('.ob-steps li.on')?.textContent.includes('What to do') && document.querySelector('.ob-nav .btn.fill').disabled`))
check('first visit: no sign-in buttons without a server', !/Continue with|Sign in/.test(await ev(`document.querySelector('.fnd.ob').textContent`)))
check('first visit: the shell is inert and the page is modal', await ev(`(() => { const f = [...document.querySelectorAll('.fnd:not(.st)')]; return f.length > 0 && f.every(x => x.inert) && document.querySelector('.fnd.ob').getAttribute('aria-modal') === 'true' })()`))
check('first visit: nothing is saved as onboarded yet', (await store('dsa-onboarded')) === null)
await cmdEnterOb()
async function cmdEnterOb() { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 4 }) }
await sleep(1500)
check('first visit: Cmd+Enter runs nothing underneath', await ev(`document.querySelectorAll('.fnd:not(.st) .tests, .fnd:not(.st) .errtext, .fnd:not(.st) .notice, .fnd:not(.st) .btn.busy').length`) === 0)

await obOpen()
await obBtn('Skip for now')
check('skip: dsa-onboarded is set', (await store('dsa-onboarded')) === '1')
check('skip: onboarding is gone and the shell is live', await ev(`!document.querySelector('.fnd.ob') && !!document.querySelector('.drawer') && ![...document.querySelectorAll('.fnd')].some(x => x.inert)`))

await obOpen()
await obCard('Learn C++ from zero')
await obCard('Learn Rust')
check('multi pick: Next enables once something is picked', await ev(`!document.querySelector('.ob-nav .btn.fill').disabled`))
await obBtn('Next')
check('multi pick: step 2 asks where to start', /Where do you want to start/.test(await obHead()), await obHead())
check('multi pick: only the two picked tracks are offered', await ev(`[...document.querySelectorAll('.ob-pk')].map(b => b.querySelector('b').textContent).join('|')`) === 'Learn C++ from zero|Learn Rust')
await obPick('Learn Rust')
await obBtn('Next')
check('multi pick: step 3 is Editor basics', await obHead() === 'Editor basics', await obHead())
await obBtn('Next')
check('multi pick: step 4 says there is no saved progress', /No saved progress found, so you start fresh\./.test(await obText()), await obText())
await obBtn('Finish')
await waitFor(`!document.querySelector('.fnd.ob')`, 5000)
await sleep(500)
check('multi pick: picking Rust lands in Rust', (await store('dsa-track')) === 'rust' && /^Rust/.test(await rowText() ?? ''), `${await store('dsa-track')} / ${await rowText()}`)
const savedSet = await settingsOf()
check('multi pick: goals are saved, Rust-and-Learn keeps C++ first and opens in Learn', JSON.stringify(savedSet.goals) === '["learn","rust"]' && savedSet.tracks[0].id === 'cpp' && savedSet.tracks[0].opens === 'learn', JSON.stringify(savedSet))

await obOpen()
await obCard('Solve problems')
await obBtn('Next')
check('single pick skips step 2: the next screen is Editor basics', await obHead() === 'Editor basics', await obHead())
await ev(`[...document.querySelectorAll('.fnd.ob [role=radio][aria-label="Accept a suggestion with"] ~ *, .fnd.ob [role=radiogroup][aria-label="Accept a suggestion with"] [role=radio]')].find(b => b.textContent.startsWith('Tab'))?.click()`)
await sleep(300)
check('single pick: an editor choice writes dsa-settings at once', (await settingsOf()).acceptKey === 'tab')
await obBtn('Back')
check('single pick: Back from step 3 returns to step 1, skipping step 2', /What do you want to do/.test(await obHead()), await obHead())
await obBtn('Next'); await obBtn('Next'); await obBtn('Finish')
await waitFor(`!document.querySelector('.fnd.ob')`, 5000)
await sleep(600)
check('single pick: Problems lands in Problems', (await store('dsa-mode')) === 'problems' && await ev(`!document.querySelector('.trkwrap')`))

await obOpen({ 'dsa-foundations': REVISE_50 })
check('found progress: step 1 says so', /We found progress in this browser/.test(await obText()), await obText())
check('found progress: the summary and a suggestion show', /C\+\+ Revise 50 of \d+/.test(await obText()) && /suggest solving problems/.test(await obText()), await obText())
check('found progress: the Revise card carries its count', await ev(`!!([...document.querySelectorAll('.ob-gc')].find(b => b.textContent.includes('Brush up'))?.textContent.includes('50 of'))`))
const progBefore = await store('dsa-foundations')
await obBtn('Use this suggestion')
check('found progress: using the suggestion picks Revise and Problems', await ev(`[...document.querySelectorAll('.ob-gc.on')].map(b => b.querySelector('b').textContent).join('|')`) === 'Brush up C++ you once knew|Solve problems')
await obBtn('Next')
check('found progress: step 2 suggests starting in Revise', await ev(`document.querySelector('.ob-pk.on')?.textContent.includes('Brush up')`) && /picks up where you left off/.test(await obText()))
await obBtn('Next'); await obBtn('Next')
check('found progress: step 4 offers Keep it (recommended) and Start fresh', await ev(`[...document.querySelectorAll('.ob-keep [role=radio]')].map(b => b.querySelector('b').textContent).join('|')`) === 'Keep it|Start fresh' && /Recommended/.test(await obText()))
await obBtn('Finish')
await waitFor(`!document.querySelector('.fnd.ob')`, 5000)
await sleep(800)
check('found progress: Keep it leaves progress unchanged', JSON.stringify(JSON.parse(await store('dsa-foundations')).lessons) === JSON.stringify(JSON.parse(progBefore).lessons))
check('found progress: lands in Revise', (await store('dsa-cpp-path')) === 'revise' && /C\+\+ · Revise/.test(await rowText() ?? ''), String(await rowText()))

await obOpen({ 'dsa-foundations': REVISE_50, 'dsa-code': { x: { cpp: 'int main(){}' } }, 'dsa-status': { a: 'complete' }, 'dsa-rust': { lessons: {} }, 'dsa-cpp-learn': { lessons: {} } })
await obCard('Solve problems')
await obBtn('Next'); await obBtn('Next')
await obPick('Start fresh')
check('start fresh: asks to confirm and nothing is cleared yet', await ev(`!!document.querySelector('.ob-note.warn')`) && (await store('dsa-foundations')) !== null)
check('start fresh: Finish is held until the choice is confirmed', await ev(`document.querySelector('.ob-nav .btn.fill').disabled`))
await obBtn('Download backup and start fresh')
await sleep(1200)
const files = readdirSync(dlDir)
check('start fresh: a backup file is downloaded', files.some(f => /^dsa-progress-.*\.json$/.test(f)), JSON.stringify(files))
const gone = []
for (const k of ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status']) gone.push(await store(k) === null)
check('start fresh: the synced progress keys are cleared', gone.every(Boolean), JSON.stringify(gone))
check('start fresh: dsa-settings is kept', (await store('dsa-settings')) !== null)
check('start fresh: the screen says so', /Backup downloaded/.test(await obText()), await obText())
await obBtn('Finish')
await waitFor(`!!document.querySelector('.drawer') && !document.querySelector('.fnd.ob')`, 10000)
await sleep(800)
check('start fresh: after Finish the app has no progress and is onboarded', (await store('dsa-onboarded')) === '1' && !Object.keys(JSON.parse((await store('dsa-foundations')) ?? '{"lessons":{}}').lessons ?? {}).length && (await store('dsa-status')) === null)

// backup fails: nothing is cleared
await obOpen({ 'dsa-foundations': REVISE_50, 'dsa-status': { a: 'complete' } })
await obCard('Solve problems'); await obBtn('Next'); await obBtn('Next')
await ev(`URL.createObjectURL = () => { throw new Error('no downloads') }; 0`)
await obPick('Start fresh')
await obBtn('Download backup and start fresh')
await sleep(500)
check('backup fails: the progress keys are unchanged', (await store('dsa-foundations')) !== null && (await store('dsa-status')) !== null)
check('backup fails: a plain error is shown', /Couldn't save a backup, so nothing was cleared\./.test(await obText()), await obText())

// skip after start fresh: reloads so nothing is written back
await obOpen({ 'dsa-foundations': REVISE_50, 'dsa-status': { a: 'complete' } })
await obCard('Solve problems'); await obBtn('Next'); await obBtn('Next')
await obPick('Start fresh')
await obBtn('Download backup and start fresh')
await sleep(800)
await obBtn('Skip for now')
await waitFor(`!!document.querySelector('.drawer') && !document.querySelector('.fnd.ob')`, 10000)
await sleep(800)
await ev(`document.querySelector('.brand .iconbtn')?.click()`)
await sleep(600)
await nav(`${BASE}/`)
await waitFor(`!!document.querySelector('.drawer')`)
check('skip after start fresh: still cleared after a change and a reload', !Object.keys(JSON.parse((await store('dsa-foundations')) ?? '{"lessons":{}}').lessons ?? {}).length && (await store('dsa-status')) === null && (await store('dsa-onboarded')) === '1')

await obOpen({ 'dsa-foundations': REVISE_50 })
const midBefore = await store('dsa-foundations')
await obCard('Learn Rust'); await obBtn('Next'); await obBtn('Next')
check('reload mid flow: reached step 3', await obHead() === 'Editor basics' || /Editor basics|progress/i.test(await obHead()), await obHead())
await ev(`location.reload()`)
await waitFor(`!!document.querySelector('.fnd.ob')`, 10000)
await sleep(600)
check('reload mid flow: onboarding shows again from step 1', /What do you want to do/.test(await obHead()) && (await store('dsa-onboarded')) === null, await obHead())
check('reload mid flow: progress is unchanged', (await store('dsa-foundations')) === midBefore)

// ---- existing user ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise', 'dsa-foundations': REVISE_PASSED })
check('existing user: row says C++ · Revise', /C\+\+ · Revise/.test(await rowText() ?? ''), String(await rowText()))
check('existing user: row shows the done count', new RegExp(`3 of ${REVISE.length}`).test(await rowText() ?? ''), String(await rowText()))
check('existing user: no Learn | Revise toggle outside the menu', await ev(`!document.querySelector('.trk') && ![...document.querySelectorAll('.drawer button')].some(b => !b.closest('.tmenu') && /^(Learn|Revise)$/.test(b.textContent.trim()))`))
check('existing user: menu starts closed', !(await menuOpen()))

// ---- menu switches ----
await openMenu()
check('menu switches: menu opens', await menuOpen())
check('menu switches: C++ progress shows both paths', await ev(`/Learn \\d+ of \\d+\\s+·\\s+Revise \\d+ of \\d+/.test(document.querySelector('.tmenu .tg')?.textContent ?? '')`), String(await ev(`document.querySelector('.tmenu .tg')?.textContent`)))
check('menu switches: Rust shows "of N lessons"', await ev(`/\\d+ of \\d+ lessons/.test(document.querySelectorAll('.tmenu .tg')[1]?.textContent ?? '')`))
await ev(`[...document.querySelectorAll('.tmenu .sg button')].find(b => b.textContent === 'Learn')?.click()`)
await waitFor(`localStorage.getItem('dsa-cpp-path') === 'learn'`)
await sleep(500)
check('menu switches: dsa-cpp-path becomes learn', (await store('dsa-cpp-path')) === 'learn', String(await store('dsa-cpp-path')))
check('menu switches: menu closes', !(await menuOpen()))
check('menu switches: stage list shows the first stage', await waitFor(`document.querySelector('.nav')?.textContent.includes(${JSON.stringify(stageOne)})`), '')
check('menu switches: row now says Learn', /C\+\+ · Learn/.test(await rowText() ?? ''), String(await rowText()))

// ---- rust ----
await openMenu()
await ev(`document.querySelectorAll('.tmenu .tg')[1]?.click()`)
await waitFor(`localStorage.getItem('dsa-track') === 'rust'`)
await sleep(500)
check('rust: dsa-track becomes rust', (await store('dsa-track')) === 'rust', String(await store('dsa-track')))
check('rust: row says Rust', /^Rust/.test(await rowText() ?? ''), String(await rowText()))
check('rust: menu closed after pick', !(await menuOpen()))

// ---- keyboard and outside click ----
await openMenu()
check('keyboard: focus lands in the menu', await ev(`!!document.activeElement?.closest('.tmenu')`))
await key('ArrowUp')
await key('ArrowDown')
check('keyboard: arrows move focus inside the menu', await ev(`!!document.activeElement?.closest('.tmenu')`))
await key('Escape')
await sleep(400)
check('keyboard: Esc closes the menu and returns focus to the row', !(await menuOpen()) && await ev(`document.activeElement?.classList.contains('tr')`))
await openMenu()
await ev(`document.querySelector('.main')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
await sleep(400)
check('outside click closes the menu', !(await menuOpen()))
await openMenu()
check('menu has role=menu and a Settings link', await ev(`document.querySelector('.tmenu')?.getAttribute('role') === 'menu' && /Edit tracks in Settings/.test(document.querySelector('.tmenu .tfoot')?.textContent ?? '')`))
await click('.tmenu .tfoot')
await sleep(400)
check('settings link closes the menu', !(await menuOpen()))

// ---- hover is not selection ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise', 'dsa-foundations': REVISE_PASSED })
await openMenu()
const rect = await ev(`(() => { const r = document.querySelectorAll('.tmenu .tg')[1].getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 } })()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
await sleep(400)
check('hover is not selection: hovered group has no aria-current or check', await ev(`(() => { const g = document.querySelectorAll('.tmenu .tg')[1]; return !g.querySelector('[aria-current]') && !g.hasAttribute('aria-current') && !g.querySelector('.ck') && !g.classList.contains('on') && g.matches(':hover') })()`))
check('only the active group is selected', await ev(`document.querySelectorAll('.tmenu .tg.on').length === 1 && document.querySelectorAll('.tmenu [aria-current]').length === 1`))

// ---- hidden track ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise', 'dsa-settings': { v: 1, tracks: [{ id: 'cpp', show: true, opens: 'learn' }, { id: 'rust', show: false }] } })
await openMenu()
const names = await groups()
check('hidden track: the menu has no Rust group', Array.isArray(names) && names.length === 1 && !names.includes('Rust'), JSON.stringify(names))

// ---- small viewport: the menu is never clipped ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise' })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 640, deviceScaleFactor: 1, mobile: false })
await sleep(500)
await openMenu()
const fit = await ev(`(() => { const f = document.querySelector('.tmenu .tfoot'); const r = f.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return { inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, hit: hit === f || f.contains(hit), r: [r.left, r.top, r.right, r.bottom] } })()`)
check('390x640: "Edit tracks in Settings" is fully inside the viewport', fit?.inView, JSON.stringify(fit))
check('390x640: the link is clickable (nothing covers it)', fit?.hit, JSON.stringify(fit))
await send('Emulation.clearDeviceMetricsOverride')
await sleep(300)

// ---- collapsed drawer: the compact icon opens the same menu ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise' })
await ev(`document.querySelector('.brand .iconbtn')?.click()`)
await sleep(700)
check('collapsed: the row is hidden and the icon shows with a tooltip', await ev(`(() => { const i = document.querySelector('.tr-ico'); return !!i && i.offsetParent !== null && document.querySelector('.tr').offsetParent === null && i.title === 'C++ · Revise' })()`))
await ev(`document.querySelector('.tr-ico').click()`)
await sleep(450)
check('collapsed: the icon opens the menu, fully in view', await ev(`(() => { const m = document.querySelector('.tmenu'); const r = m.getBoundingClientRect(); return m.classList.contains('open') && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })()`))
await ev(`document.querySelectorAll('.tmenu .tg')[1]?.click()`)
await waitFor(`localStorage.getItem('dsa-track') === 'rust'`)
await sleep(600)
check('collapsed: picking Rust switches the track', (await store('dsa-track')) === 'rust' && !(await menuOpen()))
check('collapsed: focus returns to the icon after a pick', await ev(`document.activeElement?.classList.contains('tr-ico')`))

// ---- keyboard: Left/Right move between segments ----
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise' })
await openMenu()
await key('ArrowRight'); await key('ArrowRight')
check('keyboard: Right arrow moves across the Learn and Revise segments', await ev(`document.activeElement?.textContent === 'Revise'`), String(await ev(`document.activeElement?.textContent`)))
await key('ArrowLeft')
check('keyboard: Left arrow moves back', await ev(`document.activeElement?.textContent === 'Learn'`))
await key('ArrowDown')
check('keyboard: Down arrow moves to the next group', await ev(`document.activeElement?.textContent.includes('Rust')`))
check('menu has no role=group inside role=menu', await ev(`!document.querySelector('.tmenu [role=group]')`))
await ev(`document.querySelector('.main')?.focus?.(); document.querySelector('.trkwrap .tr').focus(); document.querySelector('.brand .iconbtn').focus()`)
await sleep(400)
check('focus leaving the menu closes it', !(await menuOpen()))

// ---- settings page ----
const openSettingsPage = async (section = 'Edit') => {
  await ev(`document.querySelector('.bk .iconbtn')?.click()`)
  await sleep(250)
  await ev(`[...document.querySelectorAll('.bk-menu .bk-item')].find(b => b.textContent.trim().endsWith('Settings'))?.click()`)
  await waitFor(`!!document.querySelector('.fnd.st')`, 4000)
  await sleep(500)
}
const sec = name => ev(`[...document.querySelectorAll('.st-mi')].find(b => b.textContent.includes(${JSON.stringify(name)}))?.click()`).then(() => sleep(450))
const radio = (group, label) => ev(`[...document.querySelectorAll('.st [role=radiogroup][aria-label=${JSON.stringify(group)}] [role=radio]')].find(b => b.textContent.startsWith(${JSON.stringify(label)}))?.click()`).then(() => sleep(300))
const sw = label => ev(`document.querySelector('.st [role=switch][aria-label=${JSON.stringify(label)}]')?.click()`).then(() => sleep(300))
const done = () => ev(`[...document.querySelectorAll('.st-hdr .btn')].find(b => b.textContent.trim() === 'Done')?.click()`).then(() => sleep(400))

await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise', 'dsa-foundations': REVISE_PASSED })
await openSettingsPage()
check('open from menu: the Settings heading shows', await ev(`document.querySelector('.fnd.st .st-hdr h2')?.textContent === 'Settings'`))
check('settings: three sections in the left list', await ev(`[...document.querySelectorAll('.st-mi b')].map(b => b.textContent).join('|')`) === "What you're learning|Editor|Sync & data")
check('settings: no save button', await ev(`![...document.querySelectorAll('.st button')].some(b => /^save/i.test(b.textContent.trim()))`))
check('settings: every editor row explains itself', await (async () => { await sec('Editor'); return ev(`[...document.querySelectorAll('.st-row')].length === 4 && [...document.querySelectorAll('.st-row')].every(r => r.querySelector('.st-tx span')?.textContent.length > 10)`) })())
check('settings: recommended choices are marked', await ev(`document.querySelectorAll('.st-opt small').length === 3`))
await sec('Sync')
check('settings: Sync shows export and import, and no account UI without a server', await ev(`/Export progress/.test(document.querySelector('.st-pane').textContent) && /Import progress/.test(document.querySelector('.st-pane').textContent) && !/Continue with GitHub/.test(document.querySelector('.st-pane').textContent)`))
await done()
check('done returns: the Settings page is gone', await ev(`!document.querySelector('.fnd.st')`))
check('done returns: the same lesson is current', await ev(`!!document.querySelector('.item.on .ttl')`))

// the same lesson title before and after
await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise', 'dsa-foundations': REVISE_PASSED })
const lessonBefore = await ev(`document.querySelector('.item.on .ttl')?.textContent`)
await openSettingsPage()
await ev(`document.querySelector('.st-hdr .iconbtn')?.click()`)
await sleep(400)
check('done returns: after Back the same lesson title is visible', !!lessonBefore && (await ev(`document.querySelector('.item.on .ttl')?.textContent`)) === lessonBefore, String(lessonBefore))

await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise' })
await openSettingsPage()
await sec('Editor')
await radio('Accept a suggestion with', 'Tab')
check('accept key: dsa-settings.acceptKey is tab', (await settingsOf()).acceptKey === 'tab')
await nav(`${BASE}/`)
await waitFor(`!!window.__monacoOptions`, 30000)
check('accept key: Monaco gets tab completion and no Enter accept after reload', await ev(`window.__monacoOptions?.acceptSuggestionOnEnter === 'off' && window.__monacoOptions?.tabCompletion === 'on'`), JSON.stringify(await ev(`window.__monacoOptions`)))

await openWith({ 'dsa-settings': { v: 1, theme: 'light' } })
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
await sleep(300)
await openSettingsPage()
await sec('Editor')
await radio('Theme', 'System')
const lum = await ev(`(() => { const m = getComputedStyle(document.querySelector('.fnd.st')).backgroundColor.match(/\\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3 })()`)
check('theme system: with a dark device the page background is dark', (await settingsOf()).theme === 'system' && lum < 60, String(lum))
await done()
check('theme system: the app shell is dark too', await waitFor(`document.querySelector('.fnd')?.dataset.theme === 'dark'`, 5000))
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
await sleep(300)
check('theme system: follows the device back to light, live', await waitFor(`document.querySelector('.fnd')?.dataset.theme === 'light'`, 5000))
await send('Emulation.setEmulatedMedia', { features: [] })

await openWith({ 'dsa-track': 'cpp', 'dsa-cpp-path': 'revise' })
await openSettingsPage()
await sw('Show Rust')
await done()
await openMenu()
const afterHide = await groups()
check('hide rust: the track menu has no Rust group', Array.isArray(afterHide) && afterHide.length === 1 && !afterHide.includes('Rust'), JSON.stringify(afterHide))
check('hide rust: saved in settings', (await settingsOf()).tracks?.find(t => t.id === 'rust')?.show === false)

await openWith({ 'dsa-track': 'rust' })
await openSettingsPage()
await radio('C++ opens in', 'Revise')
await done()
await openMenu()
await ev(`document.querySelectorAll('.tmenu .tg')[0]?.click()`)
await waitFor(`localStorage.getItem('dsa-track') === 'cpp'`)
await sleep(400)
check('opens in revise: picking the C++ group opens Revise', (await store('dsa-cpp-path')) === 'revise' && /C\+\+ · Revise/.test(await rowText() ?? ''), `${await store('dsa-cpp-path')} / ${await rowText()}`)

await openWith({})
await openSettingsPage()
const orderBefore = await ev(`[...document.querySelectorAll('.st-lh > div > b')].map(b => b.textContent).join()`)
await ev(`document.querySelector('.st [aria-label="Move Rust up"]')?.click()`)
await sleep(300)
check('move up: Rust goes first in settings and in the track menu', (await settingsOf()).tracks?.[0]?.id === 'rust' && orderBefore === 'C++,Rust')
await done()
await openMenu()
check('move up: the menu lists Rust first', (await groups())?.[0] === 'Rust')

await openWith({})
await openSettingsPage()
await ev(`document.querySelector('.st-mi')?.click()`)
await sleep(300)
await ev(`(() => { const t = document.querySelector('#st-reqt'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'Go for beginners'); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
await sleep(200)
await ev(`[...document.querySelectorAll('.st-req .btn')].find(b => /Send request/.test(b.textContent))?.click()`)
await sleep(400)
check('request box: with no server it says so', await ev(`/Requests need the app's server, which isn't set up yet\\./.test(document.querySelector('.st-req')?.textContent ?? '')`))
check('inert: the shell is inert and hidden while Settings is open', await ev(`(() => { const f = [...document.querySelectorAll('.fnd:not(.st)')]; return f.length > 0 && f.every(x => x.inert && x.getAttribute('aria-hidden') === 'true') && document.querySelector('.fnd.st').getAttribute('aria-modal') === 'true' })()`))
const RES = `document.querySelectorAll('.fnd:not(.st) .tests, .fnd:not(.st) .errtext, .fnd:not(.st) .notice').length + document.querySelectorAll('.fnd:not(.st) .btn.busy').length`
const cmdEnter = async () => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 4 }) }
await cmdEnter()
await sleep(2500)
check('Cmd+Enter while Settings is open runs nothing', (await ev(RES)) === 0, String(await ev(RES)))
await key('Escape')
await sleep(300)
check('Esc closes the page', await ev(`!document.querySelector('.fnd.st')`))
check('inert: the shell is live again after closing', await ev(`![...document.querySelectorAll('.fnd')].some(x => x.inert || x.hasAttribute('aria-hidden'))`))
await cmdEnter()
check('Cmd+Enter works again after Settings closes (control)', await waitFor(`(${RES}) > 0`, 20000))

// ---- problems ----
await openWith({ 'dsa-mode': 'problems' })
check('problems: there is no track row', await ev(`!document.querySelector('.trkwrap') && !!document.querySelector('.drawer')`))

check('signed out build: no account row without VITE_API_URL', await ev(`!document.querySelector('.acct')`))

}
// ---- accounts and sync (fake API) ----
const R = REVISE.map(l => l.id)
const at0 = 1700000000000
const les = (...ids) => ({ lessons: Object.fromEntries(ids.map(id => [id, { passedAt: at0, at: at0 }])), open: {} })
const USER = (over = {}) => ({ id: 'u1', name: 'Ada', avatar: null, providers: ['github'], onboarded: true, ...over })
const fake = createFakeApi('/fakeapi')
await fake.attach(send, ws)
const FS = fake.state
const resetFake = (user, keys = {}) => { FS.user = user; FS.keys = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, { value: v, rev: 1, at: Date.now() }])); FS.log = []; FS.devices = user ? [{ id: 'dx', label: 'Safari on iOS', lastSeen: Date.now() - 120000 }] : []; FS.requests = [] }
vite2 = spawn('npx', ['vite', '--port', '5198', '--strictPort'], { stdio: 'ignore', env: { ...process.env, VITE_API_URL: '/fakeapi' } })
await sleep(4500)
const ACCT = 'http://localhost:5198'
const acctOpen = async (entries, wait = '.drawer') => {
  // The blank page used for seeding runs the app against the old storage; keep it from touching the fake's account.
  const who = FS.user; FS.user = null
  await nav(`${ACCT}/?blank`)
  FS.user = who
  await ev(`localStorage.clear(); sessionStorage.clear(); ${Object.entries(entries).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`).join(';')}; 0`)
  await nav(`${ACCT}/`)
  await waitFor(`!!document.querySelector(${JSON.stringify(wait)})`, 15000)
}
const lsJson = async k => JSON.parse((await store(k)) ?? 'null')
const ONB = { 'dsa-onboarded': '1' }
const sleepLog = () => FS.log.map(l => `${l.method} ${l.path.split('?')[0]}`)

// signed out: an account row that says Sign in, one GET /me and nothing else
resetFake(null)
await acctOpen({ ...ONB, 'dsa-foundations': les(R[0]) })
FS.log = []; await ev(`location.reload()`)   // the blank page used for seeding also asked; count a clean load
await sleep(1500)
await waitFor(`!!document.querySelector('.acct')`, 8000)
await sleep(1500)
check('signed out: the drawer shows a Sign in row', await ev(`document.querySelector('.acct')?.textContent.includes('Sign in') ?? false`))
check('signed out: the only call is GET /me (401 is signed out, no sync)', JSON.stringify(sleepLog()) === JSON.stringify(['GET /me']), JSON.stringify(sleepLog()))
await click('.acct'); await sleep(500)
check('signed out: the row opens Settings on Sync & data', await ev(`document.querySelector('.st-nav .st-mi.on')?.textContent.includes('Sync') ?? false`))
check('signed out: sign-in links go to /auth/<provider>/start?return=', await ev(`[...document.querySelectorAll('.st-signbtn')].map(a => a.getAttribute('href')).join('|')`) === '/fakeapi/auth/github/start?return=%2F%3Fsettings%3Dsync|/fakeapi/auth/google/start?return=%2F%3Fsettings%3Dsync')

// signed in, both sides differ: load merges, the page reloads from storage, nothing stale is written back
resetFake(USER(), { 'dsa-foundations': les(R[1]) })
await acctOpen({ ...ONB, 'dsa-foundations': les(R[0]) })
check('load: the merged progress reaches storage', await waitFor(`(() => { try { const l = JSON.parse(localStorage.getItem('dsa-foundations')).lessons; return !!l['${R[0]}'] && !!l['${R[1]}'] } catch { return false } })()`, 15000))
await waitFor(`/Revise.*2 of/.test(document.querySelector('.trkwrap .tr')?.textContent ?? '')`, 15000)
check('load: the app was reloaded and shows the merged count', /Revise.*2 of/.test(await rowText() ?? ''), String(await rowText()))
await sleep(4500)
const after = await lsJson('dsa-foundations')
check('load: storage still holds both lessons a few seconds later (no stale write-back)', !!after?.lessons?.[R[0]] && !!after?.lessons?.[R[1]])
check('load: the account got the local-only lesson', !!FS.keys['dsa-foundations']?.value?.lessons?.[R[0]] && !!FS.keys['dsa-foundations']?.value?.lessons?.[R[1]])
check('signed in: the row shows the name and Synced', await ev(`/Ada/.test(document.querySelector('.acct')?.textContent ?? '') && /Synced/.test(document.querySelector('.acct')?.textContent ?? '')`), await ev(`document.querySelector('.acct')?.textContent`))

// another device changes a key; coming back to the tab pulls it and reloads
await ev(`sessionStorage.removeItem('dsa-sync-reload'); window.__m = 1; 0`)
FS.keys['dsa-rust'] = { value: les('rs-x'), rev: 1, at: Date.now() }
await ev(`document.dispatchEvent(new Event('visibilitychange')); 0`)
check('visible: a changed key is pulled into storage', await waitFor(`!!localStorage.getItem('dsa-rust')`, 10000))
await sleep(1500)
check('visible: the page reloaded so the stores re-read', (await ev(`window.__m`)) === undefined || (await ev(`window.__m`)) === null)

// local change: pushed after the 3 s wait
FS.log = []
const t0 = Date.now()
await ev(`localStorage.setItem('dsa-status', JSON.stringify({ p1: { v: 'complete', at: Date.now() } })); window.dispatchEvent(new Event('dsa-storage')); 0`)
const pushed = await (async () => { const end = Date.now() + 9000; while (Date.now() < end) { if (FS.log.some(l => l.method === 'PUT')) return true; await sleep(200) } return false })()
check('local change: pushed to the account after a wait of about 3 s', pushed && Date.now() - t0 >= 2800 && !!FS.keys['dsa-status'], `${Date.now() - t0}ms`)
check('local change: only changed keys are sent', JSON.stringify(Object.keys(FS.log.find(l => l.method === 'PUT')?.body?.changes ?? {})) === '["dsa-status"]', JSON.stringify(FS.log.find(l => l.method === 'PUT')?.body?.changes && Object.keys(FS.log.find(l => l.method === 'PUT').body.changes)))

// debounced pass applies a newer remote settings change without a reload
await ev(`window.__m2 = 1; 0`)
FS.keys['dsa-settings'] = { value: { v: 1, theme: 'dark' }, rev: 99, at: Date.now() + 5000 }
await ev(`localStorage.setItem('dsa-status', JSON.stringify({ p2: { v: 'complete', at: Date.now() } })); window.dispatchEvent(new Event('dsa-storage')); 0`)
check('debounced pass: a newer remote theme is applied via syncNow, no reload', await waitFor(`JSON.parse(localStorage.getItem('dsa-settings') || '{}').theme === 'dark'`, 9000) && (await ev(`window.__m2`)) === 1)

// Settings: account, devices, sign out
await click('.acct'); await sleep(500)
check('settings: account card shows the name, provider and devices list', await ev(`(t => /Ada/.test(t) && /Signed in with GitHub/.test(t) && /Safari on iOS/.test(t))(document.querySelector('.st-pane')?.textContent ?? '')`))
check('settings: link Google is offered, GitHub is not', await ev(`(t => /Link Google/.test(t) && !/Link GitHub/.test(t))(document.querySelector('.st-pane')?.textContent ?? '')`))
await ev(`[...document.querySelectorAll('.st-pane button')].find(b => b.textContent.trim() === 'Sign out')?.click()`); await sleep(1200)
check('sign out: POST /auth/signout, the pane shows Not signed in', FS.log.some(l => l.method === 'POST' && l.path === '/auth/signout') && await ev(`/Not signed in/.test(document.querySelector('.st-pane')?.textContent ?? '')`))
check('sign out: progress stays in this browser', !!(await lsJson('dsa-foundations'))?.lessons?.[R[0]])

// delete cloud data needs a confirmation
resetFake(USER(), { 'dsa-foundations': les(R[1]) })
await acctOpen({ ...ONB, 'dsa-foundations': les(R[1]) })
await waitFor(`!!document.querySelector('.acct')`, 8000); await click('.acct'); await sleep(600)
await ev(`[...document.querySelectorAll('.st-pane button')].find(b => b.textContent.includes('Delete cloud data'))?.click()`); await sleep(300)
check('delete: first click only asks (nothing deleted yet)', !FS.log.some(l => l.method === 'DELETE') && await ev(`/Delete for good/.test(document.querySelector('.st-pane')?.textContent ?? '')`))
await ev(`[...document.querySelectorAll('.st-pane button')].find(b => b.textContent.includes('Delete for good'))?.click()`); await sleep(1000)
check('delete: DELETE /me, then signed out and local progress kept', FS.log.some(l => l.method === 'DELETE' && l.path === '/me') && await ev(`/Not signed in/.test(document.querySelector('.st-pane')?.textContent ?? '')`) && !!(await lsJson('dsa-foundations')))

// request box against the API
await click('.st-mi:nth-child(1)'); await sleep(500)
await ev(`(() => { const t = document.querySelector('#st-reqt'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'Go for beginners'); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
await sleep(200); await ev(`[...document.querySelectorAll('.st-req button')].find(b => b.textContent.includes('Send request'))?.click()`); await sleep(800)
check('request box: POST /requests reaches the API and says sent', FS.requests.length === 1 && FS.requests[0].text === 'Go for beginners' && await ev(`/Request sent/.test(document.querySelector('.st-req')?.textContent ?? '')`))

// ---- onboarding step 4 with an account ----
const toStep4 = async () => {
  await waitFor(`!!document.querySelector('.fnd.ob')`, 15000); await sleep(400)
  await obCard('Solve problems'); await obBtn('Next'); await obBtn('Next')
  await waitFor(`/Keep your progress with you/.test(document.querySelector('.fnd.ob .ob-body h2')?.textContent ?? '')`, 5000)
  await sleep(1200)
}
// every backup has the same daily filename and Chrome overwrites it, so count completed downloads from CDP events instead of files
const nFiles = () => dlDone
{
  // both sides have progress, Use my account
  resetFake(USER({ onboarded: false }), { 'dsa-foundations': les(R[1]) })
  await acctOpen({ 'dsa-foundations': les(R[0]) }, '.fnd.ob')
  await toStep4()
  const t = await obText()
  check('onboarding both: shows the browser, the account and the three choices', /On this browser/.test(t) && /In your account/.test(t) && /Keep both/.test(t) && /Use my account/.test(t) && /Use this browser/.test(t) && !/Start fresh/.test(t), t.slice(0, 200))
  check('onboarding both: Finish waits for a choice', await ev(`[...document.querySelectorAll('.fnd.ob .ob-nav .btn')].find(b => b.textContent.includes('Finish'))?.disabled === true`))
  check('onboarding both: nothing synced before the choice', !FS.log.some(l => l.method === 'PUT'))
  const f0 = nFiles()
  await obPick('Use my account'); await click('[data-testid=syncchoice-go]'); await sleep(1200)
  check('onboarding both: use my account downloads a backup first', nFiles() === f0 + 1, `${f0} -> ${nFiles()}`)
  const l = (await lsJson('dsa-foundations'))?.lessons ?? {}
  check('onboarding both: this browser now holds only the account progress', !!l[R[1]] && !l[R[0]])
  await obBtn('Finish'); await sleep(2500)
  check('onboarding both: finishing keeps the account progress and records onboarded', (await store('dsa-onboarded')) === '1' && FS.user.onboarded === true && Object.keys((await lsJson('dsa-foundations'))?.lessons ?? {}).join() === R[1], `${await store('dsa-onboarded')} ${FS.user.onboarded} lessons=${Object.keys((await lsJson('dsa-foundations'))?.lessons ?? {}).join()} R0=${R[0]} R1=${R[1]} log=${JSON.stringify(FS.log.map(l => `${l.method} ${l.path}${l.body ? ' ' + JSON.stringify(l.body).slice(0, 200) : ''}`))}`)
}
{
  // both sides, Use this browser: asks first, downloads the account's backup, overwrites the account
  resetFake(USER({ onboarded: false }), { 'dsa-foundations': les(R[1]) })
  await acctOpen({ 'dsa-foundations': les(R[0]) }, '.fnd.ob')
  await toStep4()
  const f0 = nFiles()
  await obPick('Use this browser'); await click('[data-testid=syncchoice-go]'); await sleep(500)
  check('onboarding browser: asks for confirmation, changes nothing yet', /This replaces the progress saved in your account/.test(await obText()) && !FS.log.some(l => l.method === 'PUT') && nFiles() === f0)
  await ev(`window.__blobs = []; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = b => { window.__blobs.push(b.size); return o(b) }; 0`)   // same-name downloads can be merged by Chrome, so watch the blob instead
  await click('[data-testid=syncchoice-go]'); await sleep(3500)
  check('onboarding browser: the account backup was downloaded and the account now matches this browser', (await ev(`window.__blobs.length`)) === 1 && !!FS.keys['dsa-foundations'].value.lessons[R[0]] && !FS.keys['dsa-foundations'].value.lessons[R[1]], `files ${f0}->${nFiles()} keys ${JSON.stringify(Object.keys(FS.keys['dsa-foundations'].value.lessons))}`)
}
{
  // both sides, Keep both
  resetFake(USER({ onboarded: false }), { 'dsa-foundations': les(R[1]) })
  await acctOpen({ 'dsa-foundations': les(R[0]) }, '.fnd.ob')
  await toStep4()
  await click('[data-testid=syncchoice-go]'); await sleep(1500)
  const l = (await lsJson('dsa-foundations'))?.lessons ?? {}
  check('onboarding merge: Keep both merges into this browser and the account', !!l[R[0]] && !!l[R[1]] && !!FS.keys['dsa-foundations'].value.lessons[R[0]] && !!FS.keys['dsa-foundations'].value.lessons[R[1]])
}
{
  // only the account has progress
  resetFake(USER({ onboarded: false }), { 'dsa-foundations': les(R[1], R[2]) })
  await acctOpen({}, '.fnd.ob')
  await toStep4()
  check('onboarding account only: Welcome back', /Welcome back/.test(await obText()))
  await obBtn('Finish')
  check('onboarding account only: the account progress is loaded after finishing', await waitFor(`!!localStorage.getItem('dsa-foundations')`, 12000))
  await sleep(2500)
  check('onboarding account only: both account lessons are in this browser', Object.keys((await lsJson('dsa-foundations'))?.lessons ?? {}).length === 2)
}
{
  // only this browser has progress: Keep it pushes it
  resetFake(USER({ onboarded: false }), {})
  await acctOpen({ 'dsa-foundations': les(R[0]) }, '.fnd.ob')
  await toStep4()
  const t = await obText()
  check('onboarding browser only: Keep it / Start fresh, wording for the account', /Add this progress to your account/.test(t) && /Start fresh/.test(t))
  await obBtn('Finish'); await sleep(2500)
  check('onboarding browser only: Finish pushes it to the account and marks onboarded', !!FS.keys['dsa-foundations']?.value?.lessons?.[R[0]] && FS.user.onboarded === true)
}
{
  // back from the sign-in redirect lands on step 4
  resetFake(USER({ onboarded: false }), {})
  { const who = FS.user; FS.user = null; await nav(`${ACCT}/?blank`); FS.user = who }
  await ev(`localStorage.clear(); sessionStorage.setItem('dsa-onboard-draft', JSON.stringify({ goals: ['rust'], start: 'rust' })); 0`)
  await nav(`${ACCT}/?onboard=1`)
  await waitFor(`!!document.querySelector('.fnd.ob')`, 15000); await sleep(1000)
  check('onboarding resume: ?onboard=1 lands on step 4, signed in, answers kept', /Keep your progress with you/.test(await obHead()) && /Signed in as Ada/.test(await obText()) && !(await ev(`location.search`)))
  // signed out view of step 4
  resetFake(null)
  await nav(`${ACCT}/?blank`); await ev(`localStorage.clear(); 0`)
  await nav(`${ACCT}/`); await waitFor(`!!document.querySelector('.fnd.ob')`, 15000)
  await toStep4().catch(() => {})
  check('onboarding signed out: step 4 offers GitHub and Google', await ev(`[...document.querySelectorAll('.fnd.ob .ob-signbtn')].map(a => a.getAttribute('href')).join('|')`) === '/fakeapi/auth/github/start?return=%2F%3Fonboard%3D1|/fakeapi/auth/google/start?return=%2F%3Fonboard%3D1')
  // returning user on a new device: the account is onboarded, no onboarding page
  resetFake(USER({ onboarded: true }), { 'dsa-foundations': les(R[1]) })
  await acctOpen({}, '.drawer'); await sleep(2500)
  check('new device, onboarded account: no onboarding page, progress pulled', await ev(`!document.querySelector('.fnd.ob')`) && !!(await lsJson('dsa-foundations')) && (await store('dsa-onboarded')) === '1')
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll shell browser checks passed')
stop(failures.length ? 1 : 0)
