#!/usr/bin/env node
// Browser self-test for the drawer track row and its grouped menu, headless Chrome over CDP.
// Usage: node scripts/browser-selftest-shell.mjs
// Uses the dev server already on :5173 when there is one, otherwise starts its own on :5197.
// Cases: onboarding (first visit, skip, multi pick, single pick, found progress, start fresh, reload), existing user, menu switches, rust, hidden track, problems, hover is not selection, keyboard and outside click.
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STAGES } from '../src/data/cpp-learn/index.js'
import { LESSONS as REVISE } from '../src/data/foundations/index.js'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DBG = 9381
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : '\n      ' + detail}`); if (!ok) failures.push(name) }

let BASE = 'http://localhost:5173', vite = null
try { await fetch(BASE) } catch { BASE = 'http://localhost:5197'; vite = spawn('npx', ['vite', '--port', '5197', '--strictPort'], { stdio: 'ignore' }); await sleep(4000) }
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'sh-chrome-'))}`,
  '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' })
const stop = code => { vite?.kill(); chrome.kill(); process.exit(code) }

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
  const on = e => { const m = JSON.parse(e.data); if (m.id === mine) { ws.removeEventListener('message', on); resolve(m.result) } }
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
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true })
const REVISE_50 = { lessons: Object.fromEntries(REVISE.slice(0, 50).map(l => [l.id, { passedAt: 1700000000000 }])), last: REVISE[50].id, open: {} }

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

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll shell browser checks passed')
stop(failures.length ? 1 : 0)
