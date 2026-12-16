#!/usr/bin/env node
// Browser self-test for the typed custom-input widgets (Problems mode), headless Chrome over CDP.
// Usage: node scripts/browser-selftest-inputs.mjs        (starts its own dev server on :5175 unless BASE is set)
//   SHOTS=<dir>  only take fold screenshots (one problem per widget type, light and dark), no compiling
// Cases (each runs in C++ and in Python): an int[] + int problem (Koko), a tree problem (Zigzag), a grid problem
// (Maximum Rectangle). Each edits through the widgets, checks the converted-input preview, presses
// "Run this input" and checks the printed output against an independent answer.
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DBG = 9391
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : '\n      ' + detail}`); if (!ok) failures.push(name) }
const SHOTS = process.env.SHOTS ?? ''

let BASE = process.env.BASE ?? 'http://localhost:5175', vite = null
if (!process.env.BASE) { vite = spawn('npx', ['vite', '--port', '5175', '--strictPort'], { stdio: 'ignore' }); await sleep(4000) }
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'ti-chrome-'))}`,
  '--no-first-run', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' })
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
  const on = e => { const m = JSON.parse(e.data); if (m.id === mine) { clearTimeout(t); ws.removeEventListener('message', on); resolve(m.result) } }
  const t = setTimeout(() => { ws.removeEventListener('message', on); resolve(undefined) }, 15000)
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
const click = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true })()`)
const text = sel => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`)
const key = async (k, code = k) => {
  const vk = { Enter: 13, Backspace: 8 }[k]
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: k === 'Enter' ? '\r' : undefined })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await sleep(200)
}
const type = async t => { await send('Input.insertText', { text: t }); await sleep(150) }
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
const preview = () => text('[data-testid=ti-preview]')

const SOL = {
  'koko-eating-bananas': {
    cpp: `class Solution {
public:
    int minEatingSpeed(vector<int>& piles, int h) {
        int lo = 1, hi = *max_element(piles.begin(), piles.end());
        while (lo < hi) {
            int m = lo + (hi - lo) / 2; long long t = 0;
            for (int p : piles) t += (p + m - 1) / m;
            if (t <= h) hi = m; else lo = m + 1;
        }
        return lo;
    }
};`,
    python: `from typing import List

class Solution:
    def minEatingSpeed(self, piles: List[int], h: int) -> int:
        lo, hi = 1, max(piles)
        while lo < hi:
            m = (lo + hi) // 2
            if sum((p + m - 1) // m for p in piles) <= h: hi = m
            else: lo = m + 1
        return lo
`,
  },
  'zigzag-level-order': {
    cpp: `struct TreeNode {
    int val; TreeNode* left; TreeNode* right;
    TreeNode(int x):val(x),left(nullptr),right(nullptr){}
};

class Solution {
public:
    vector<vector<int>> zigzagLevelOrder(TreeNode* root) {
        vector<vector<int>> res; if (!root) return res;
        queue<TreeNode*> q; q.push(root); bool ltr = true;
        while (!q.empty()) {
            int n = q.size(); vector<int> lvl(n);
            for (int i = 0; i < n; i++) { auto x = q.front(); q.pop(); lvl[ltr ? i : n - 1 - i] = x->val; if (x->left) q.push(x->left); if (x->right) q.push(x->right); }
            res.push_back(lvl); ltr = !ltr;
        }
        return res;
    }
};`,
    python: `from typing import List
from collections import deque

class TreeNode:
    def __init__(self, x):
        self.val = x
        self.left = None
        self.right = None

class Solution:
    def zigzagLevelOrder(self, root) -> List[List[int]]:
        res = []
        if not root: return res
        q = deque([root]); ltr = True
        while q:
            lvl = []
            for _ in range(len(q)):
                x = q.popleft(); lvl.append(x.val)
                if x.left: q.append(x.left)
                if x.right: q.append(x.right)
            res.append(lvl if ltr else lvl[::-1]); ltr = not ltr
        return res
`,
  },
  'maximum-rectangle': {
    cpp: `class Solution {
public:
    int maximalRectangle(vector<vector<char>>& m) {
        if (m.empty()) return 0;
        int R = m.size(), C = m[0].size(), best = 0; vector<int> h(C, 0);
        for (int i = 0; i < R; i++) {
            for (int j = 0; j < C; j++) h[j] = m[i][j] == '1' ? h[j] + 1 : 0;
            for (int j = 0; j < C; j++) { int mn = h[j]; for (int k = j; k < C && h[k] > 0; k++) { mn = min(mn, h[k]); best = max(best, mn * (k - j + 1)); } }
        }
        return best;
    }
};`,
    python: `from typing import List

class Solution:
    def maximalRectangle(self, matrix: List[List[str]]) -> int:
        best = 0
        C = len(matrix[0]); h = [0] * C
        for row in matrix:
            for j in range(C): h[j] = h[j] + 1 if row[j] == '1' else 0
            for j in range(C):
                mn = h[j]; k = j
                while k < C and h[k] > 0:
                    mn = min(mn, h[k]); best = max(best, mn * (k - j + 1)); k += 1
        return best
`,
  },
}

async function openProblem(id, theme = 'light', sols = true) {
  await nav(`${BASE}/?blank`)
  const code = sols && SOL[id] ? { [id]: { v: { cpp: SOL[id].cpp, python: SOL[id].python }, at: Date.now() } } : {}
  await ev(`localStorage.clear(); localStorage.setItem('dsa-onboarded','1'); localStorage.setItem('dsa-mode','problems'); localStorage.setItem('dsa-last-problem', ${JSON.stringify(id)});
    localStorage.setItem('dsa-desc-hidden','1'); localStorage.setItem('dsa-settings', JSON.stringify({ theme: ${JSON.stringify(theme)} }));
    localStorage.setItem('dsa-code', ${JSON.stringify(JSON.stringify(code))}); 0`)
  await nav(`${BASE}/`)
  await waitFor(`!!document.querySelector('.editor-col .fold')`)
  await click('button[title="Custom input"]')
  await waitFor(`!!document.querySelector('.fold.open .ti')`)
  await sleep(700)
}
async function lang(l) {
  await ev(`[...document.querySelectorAll('.lang button')].find(b => b.textContent.startsWith(${JSON.stringify(l)}))?.click()`)
  await sleep(500)
}
async function runCustom() {
  if (process.env.NORUN) return { done: true, out: '(skipped)', bad: false, state: await ev(`JSON.stringify({ chips: [...document.querySelectorAll('.ti-cc input')].map(i => i.value), h: document.querySelector('#ti-h')?.value, err: [...document.querySelectorAll('.ti-vmsg.bad')].map(e => e.textContent), dis: document.querySelector('.ti-actions .btn.fill')?.disabled, prev: document.querySelector('[data-testid=ti-preview]')?.innerText })`) }
  await ev(`document.querySelector('.ti-actions .btn.fill')?.click()`)
  await sleep(500)
  const done = await waitFor(`/Custom input ran|Compiler error|Python error|Runtime error|Time limit|Something went wrong/.test(document.querySelector('.res')?.innerText ?? '')`, 120000)
  const out = await ev(`(() => { const r = document.querySelector('.res'); return { all: r?.innerText ?? '', out: r?.querySelector('.outbox pre')?.innerText ?? null, bad: !!r?.querySelector('.notice.bad') } })()`)
  return { done, ...out }
}

if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true })
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  const routes = { array: 'koko-eating-bananas', fields: 'min-window-subseq', grid: 'merge-intervals', 'grid-matrix': 'maximum-rectangle', tree: 'zigzag-level-order', list: 'merge-k-sorted-lists' }
  for (const [route, id] of Object.entries(routes)) for (const theme of ['light', 'dark']) {
    await openProblem(id, theme, false)
    await ev(`document.querySelector('.fold.open .ti')?.scrollIntoView({ block: 'center' }); 0`)
    await waitFor(`(document.querySelector('.ti .ms')?.getBoundingClientRect().width ?? 99) < 24`, 15000)
    await sleep(600)
    const r = await ev(`(() => { const b = document.querySelector('.cin.typed')?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null })()`)
    const shot = await send('Page.captureScreenshot', { format: 'png', ...(r ? { clip: { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: r.w + 24, height: Math.min(r.h + 24, 1000 - Math.max(0, r.y - 12)), scale: 1 } } : {}) })
    writeFileSync(join(SHOTS, `typed-${route}-${theme}.png`), Buffer.from(shot.data, 'base64'))
    console.log(`shot typed-${route}-${theme}.png`, JSON.stringify(r))
  }
  stop(0)
}

const ONLY = process.env.ONLY ?? ''
// ---- 1. int[] + int: Koko Eating Bananas ----
if (!ONLY || ONLY === 'koko') {
await openProblem('koko-eating-bananas')
check('koko: chips for piles and a field for h', await ev(`document.querySelectorAll('.ti-cc input').length`) === 4 && await ev(`document.querySelector('#ti-h')?.value`) === '8')
check('koko: preview starts as the default input', await preview() === 'piles\t3 6 7 11\nh\t8' || /3 6 7 11/.test(await preview() ?? ''), String(await preview()))
await click('.ti-add')
await sleep(200)
await type('20')
await key('Enter')
await sleep(150)
check('koko: Enter adds another chip', await ev(`document.querySelectorAll('.ti-cc input').length`) === 6)
await type('5')
await key('Backspace'); await key('Backspace')   // clears the 5, then removes the empty chip
await sleep(200)
check('koko: Backspace on an empty chip removes it', await ev(`document.querySelectorAll('.ti-cc input').length`) === 5)
await ev(`(() => { const i = document.querySelector('#ti-h'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '9'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`)
await sleep(300)
const kokoPrev = await preview()
check('koko: preview shows the converted text', /3 6 7 11 20/.test(kokoPrev ?? '') && /\b9\b/.test(kokoPrev ?? ''), String(kokoPrev))
const kokoWant = (() => { const a = [3, 6, 7, 11, 20], h = 9; let lo = 1, hi = 20; while (lo < hi) { const m = (lo + hi) >> 1; const t = a.reduce((s, p) => s + Math.ceil(p / m), 0); if (t <= h) hi = m; else lo = m + 1 } return String(lo) })()
// invalid state disables Run
await ev(`(() => { const i = document.querySelector('#ti-h'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'x'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`)
await sleep(300)
check('koko: an invalid field disables Run this input', await ev(`document.querySelector('.ti-actions .btn.fill')?.disabled`) === true)
await ev(`(() => { const i = document.querySelector('#ti-h'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '9'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`)
await sleep(300)
// two-way text mode
await click('.ti-sw'); await sleep(300)
check('koko: Edit as text shows the same input', await ev(`document.querySelector('.ti-ta')?.value`) === '3 6 7 11 20\n9', String(await ev(`document.querySelector('.ti-ta')?.value`)))
await ev(`(() => { const t = document.querySelector('.ti-ta'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, '3 6 7 11\\n8'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`)
await click('.ti-sw'); await sleep(300)
check('koko: back to fields parses the text', await ev(`document.querySelectorAll('.ti-cc input').length`) === 4 && await ev(`document.querySelector('#ti-h')?.value`) === '8')
await ev(`(() => { const i = document.querySelector('#ti-h'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '9'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`)
await sleep(300)
await click('.ti-add'); await sleep(300)
check('koko: the add button focuses the new chip', await ev(`document.activeElement?.getAttribute('aria-label')`) === 'piles 5', String(await ev(`document.activeElement?.outerHTML?.slice(0, 80)`)))
await ev(`document.querySelectorAll('.ti-cc input')[4]?.focus()`)
await type('20'); await sleep(300)
for (const l of ['C++', 'Python']) {
  await lang(l)
  const r = await runCustom()
  check(`koko ${l}: output shown, no compile or parse error`, r.done && !r.bad && r.out?.trim() === kokoWant, `want ${kokoWant}, got ${JSON.stringify(r)}`)
}

}
// ---- 2. tree: Zigzag Level Order ----
if (!ONLY || ONLY === 'zigzag') {
await openProblem('zigzag-level-order')
check('zigzag: the SVG tree has 5 nodes and the default level order', await ev(`document.querySelectorAll('.ti-tn').length`) === 5 && /3 9 20 null null 15 7/.test(await preview() ?? ''), String(await preview()))
await ev(`[...document.querySelectorAll('.ti-tn')].find(g => g.textContent.trim().startsWith('15')).dispatchEvent(new MouseEvent('click', { bubbles: true }))`)
await sleep(300)
check('zigzag: clicking a node selects it and focuses the value box', await ev(`document.querySelector('.ti-selbar input')?.value`) === '15')
await ev(`[...document.querySelectorAll('.ti-selbar button')].find(b => /Left child/.test(b.textContent)).click()`)
await sleep(300)
check('zigzag: Left child adds a node and updates the level order', await ev(`document.querySelectorAll('.ti-tn').length`) === 6 && /3 9 20 null null 15 7 21/.test(await preview() ?? ''), String(await preview()))
for (const l of ['C++', 'Python']) {
  await lang(l)
  const r = await runCustom()
  check(`zigzag ${l}: output shown, no compile or parse error`, r.done && !r.bad && r.out?.trim() === '[[3],[20,9],[15,7],[21]]', JSON.stringify(r))
}

}
// ---- 3. grid: Maximum Rectangle ----
if (!ONLY || ONLY === 'matrix') {
await openProblem('maximum-rectangle')
check('matrix: a 4 x 5 toggle grid', await ev(`document.querySelectorAll('button.ti-gc').length`) === 20)
await ev(`document.querySelector('button.ti-gc[aria-label="cell 3,1"]').click()`)
await sleep(200)
await ev(`document.querySelector('button.ti-gc[aria-label="cell 3,2"]').click()`)
await sleep(300)
const gridPrev = await preview()
check('matrix: clicking cells toggles them and the preview follows', /1 1 1 1 0/.test(gridPrev ?? '') || /1 1 1 1 0/.test((gridPrev ?? '').replace(/\n/g, '\n')), String(gridPrev))
const rows = ['10100', '10111', '11111', '11110'].map(r => [...r])
const gridWant = (() => { let best = 0; const R = rows.length, C = rows[0].length; for (let r1 = 0; r1 < R; r1++) for (let r2 = r1; r2 < R; r2++) for (let c1 = 0; c1 < C; c1++) for (let c2 = c1; c2 < C; c2++) { let ok = true; for (let r = r1; r <= r2 && ok; r++) for (let c = c1; c <= c2; c++) if (rows[r][c] !== '1') { ok = false; break } if (ok) best = Math.max(best, (r2 - r1 + 1) * (c2 - c1 + 1)) } return String(best) })()
for (const l of ['C++', 'Python']) {
  await lang(l)
  const r = await runCustom()
  check(`matrix ${l}: output shown, no compile or parse error`, r.done && !r.bad && r.out?.trim() === gridWant, `want ${gridWant}, got ${JSON.stringify(r)}`)
}
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall passed')
stop(failures.length ? 1 : 0)
