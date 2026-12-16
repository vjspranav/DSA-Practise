import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOnline, subscribeOnline } from '../src/workbench/useOnline.js'
import { attachOnlineSync } from '../src/sync/onlineSync.js'

test('isOnline reads navigator.onLine and defaults to online', () => {
  assert.equal(isOnline({ onLine: true }), true)
  assert.equal(isOnline({ onLine: false }), false)
  assert.equal(isOnline(undefined), true)
})

test('subscribeOnline fires on online and offline and unsubscribes', () => {
  const win = new EventTarget(); let n = 0
  const off = subscribeOnline(() => n++, win)
  win.dispatchEvent(new Event('offline')); win.dispatchEvent(new Event('online'))
  assert.equal(n, 2)
  off(); win.dispatchEvent(new Event('online'))
  assert.equal(n, 2)
})

test('sync runs once with trigger "online" when the online event fires', async () => {
  const win = new EventTarget(); const calls = []
  const off = attachOnlineSync(win, t => { calls.push(t); return Promise.resolve() })
  win.dispatchEvent(new Event('offline'))
  assert.equal(calls.length, 0)
  win.dispatchEvent(new Event('online'))
  assert.deepEqual(calls, ['online'])
  off(); win.dispatchEvent(new Event('online'))
  assert.equal(calls.length, 1)
})

test('a failing sync does not throw out of the event handler', async () => {
  const win = new EventTarget()
  attachOnlineSync(win, () => Promise.reject(new Error('x')))
  win.dispatchEvent(new Event('online'))
  await new Promise(r => setTimeout(r, 5))
})

import { offlineStatus, offlineLine } from '../src/workbench/offlineStatus.js'
test('offlineStatus reads the runtime cache and the line says what is ready', async () => {
  const have = new Set(['/wasm-clang/sysroot.tar'])
  const fake = { keys: async () => ['dsa-app-x', 'dsa-runtime-abc'], open: async name => { assert.equal(name, 'dsa-runtime-abc'); return { match: async p => (have.has(p) ? {} : undefined) } } }
  const s = await offlineStatus(fake)
  assert.deepEqual(s, { cpp: true, python: false })
  assert.equal(offlineLine(s), 'Works offline: C++ ✓ · Python (after first run)')
  assert.deepEqual(await offlineStatus(undefined), { cpp: false, python: false })
})

import { watchUpdate, applyUpdate } from '../src/workbench/swUpdate.js'
test('watchUpdate sees a worker that is already installing when it subscribes', () => {
  const installing = new EventTarget()
  const reg = Object.assign(new EventTarget(), { active: {}, installing, waiting: null })
  const seen = []
  watchUpdate(reg, v => seen.push(v))
  assert.deepEqual(seen, [false])
  reg.waiting = { postMessage() {} }; reg.installing = null
  installing.dispatchEvent(new Event('statechange'))
  assert.equal(seen.at(-1), true)
  assert.equal(applyUpdate(reg), true)
})
