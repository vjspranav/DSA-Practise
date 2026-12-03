#!/usr/bin/env node
// Browser self-test for the drawer track row and its grouped menu, headless Chrome over CDP.
// Usage: node scripts/browser-selftest-shell.mjs
// Uses the dev server already on :5173 when there is one, otherwise starts its own on :5197.
// Cases: existing user, menu switches, rust, hidden track, problems, hover is not selection, keyboard and outside click.
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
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

const REVISE_PASSED = { lessons: Object.fromEntries(REVISE.slice(0, 3).map(l => [l.id, { passedAt: 1700000000000 }])), last: REVISE[3].id, open: {} }
const stageOne = STAGES[0].name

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

// ---- problems ----
await openWith({ 'dsa-mode': 'problems' })
check('problems: there is no track row', await ev(`!document.querySelector('.trkwrap') && !!document.querySelector('.drawer')`))

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll shell browser checks passed')
stop(failures.length ? 1 : 0)
