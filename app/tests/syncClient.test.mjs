import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSyncClient } from '../src/sync/syncClient.js'

function mem(init = {}) {
  const m = { ...init }
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v) }, removeItem: k => { delete m[k] }, m }
}
const err = (status, message) => Object.assign(new Error(message), { name: 'ApiError', status })

// Mirrors the real API: GET /sync -> { keys: { k: { value, rev, at } } }; PUT /sync -> { revs, conflicts }.
function fakeApi(initial = {}) {
  const keys = { ...initial }
  const api = {
    keys, puts: [], gets: 0, conflictOnce: [], failPut: null,
    async getSync() { api.gets++; return { keys: JSON.parse(JSON.stringify(keys)) } },
    async putSync(body) {
      api.puts.push(body)
      if (api.failPut) throw api.failPut
      const revs = {}, conflicts = []
      for (const [k, c] of Object.entries(body.changes)) {
        if (api.conflictOnce.includes(k)) { api.conflictOnce = api.conflictOnce.filter(x => x !== k); conflicts.push(k); continue }
        const cur = keys[k]?.rev ?? 0
        if (c.baseRev !== cur) { conflicts.push(k); continue }
        keys[k] = { value: c.value, rev: cur + 1, at: 5000 }
        revs[k] = cur + 1
      }
      return { revs, conflicts }
    },
  }
  return api
}
const mk = (api, storage, now = () => 1000) => createSyncClient({ api, storage, now, deviceId: 'dev1' })
const lesson = (extra = {}) => ({ lessons: { a: { passedAt: 10, ...extra } } })

test('pull merges and pushes local-only keys', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 2, at: 100 } })
  const s = mem({ 'dsa-foundations': JSON.stringify(lesson()), 'dsa-rust': JSON.stringify({ lessons: { b: { passedAt: 20 } } }) })
  const c = mk(api, s)
  const st = await c.pullMergePush()
  assert.equal(st.state, 'idle')
  const rust = JSON.parse(s.m['dsa-rust'])
  assert.deepEqual(Object.keys(rust.lessons).sort(), ['a', 'b'])
  assert.equal(api.puts.length, 1)
  assert.equal(api.puts[0].device, 'dev1')
  assert.deepEqual(Object.keys(api.puts[0].changes).sort(), ['dsa-foundations', 'dsa-rust'])
  assert.equal(api.puts[0].changes['dsa-foundations'].baseRev, 0)
  assert.equal(api.puts[0].changes['dsa-rust'].baseRev, 2)
  assert.equal(api.keys['dsa-rust'].rev, 3)
  const meta = JSON.parse(s.m['dsa-sync-meta'])
  assert.equal(meta['dsa-rust'].rev, 3)
  assert.equal(meta['dsa-rust'].hash, meta['dsa-rust'].cur)
})

test('reports which keys it changed locally', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 1, at: 100 } })
  const s = mem()
  const c = mk(api, s)
  const st = await c.pullMergePush()
  assert.deepEqual(st.changed, ['dsa-rust'])
  assert.equal(api.puts.length, 0)
  assert.deepEqual(JSON.parse(s.m['dsa-rust']), lesson())
  assert.deepEqual((await c.pullMergePush()).changed, [])
})

test('retries once on conflict', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 1, at: 100 } })
  api.conflictOnce = ['dsa-rust']
  const s = mem({ 'dsa-rust': JSON.stringify({ lessons: { b: { passedAt: 20 } } }) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(api.puts.length, 2)
  assert.equal(st.state, 'idle')
  assert.equal(api.keys['dsa-rust'].rev, 2)
})

test('a second conflict is reported, not looped', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 1, at: 100 } })
  api.putSync = async b => { api.puts.push(b); return { revs: {}, conflicts: Object.keys(b.changes) } }
  const s = mem({ 'dsa-rust': JSON.stringify({ lessons: { b: { passedAt: 20 } } }) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(api.puts.length, 2)
  assert.equal(st.state, 'error')
})

test('queues while offline', async () => {
  const api = fakeApi()
  const s = mem({ 'dsa-foundations': JSON.stringify(lesson()) })
  api.failPut = err(0, 'offline')
  const c = mk(api, s)
  const st = await c.pullMergePush()
  assert.equal(st.state, 'offline')
  const meta = JSON.parse(s.m['dsa-sync-meta'])
  assert.notEqual(meta['dsa-foundations'].cur, meta['dsa-foundations'].hash)   // still dirty
  api.failPut = null
  const st2 = await c.pullMergePush()
  assert.equal(st2.state, 'idle')
  assert.equal(api.puts.length, 2)
  assert.deepEqual(api.keys['dsa-foundations'].value, lesson())
})

test('offline on pull leaves local data alone', async () => {
  const api = fakeApi()
  api.getSync = async () => { throw err(0, 'offline') }
  const s = mem({ 'dsa-foundations': JSON.stringify(lesson()) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(st.state, 'offline')
  assert.deepEqual(JSON.parse(s.m['dsa-foundations']), lesson())
})

test('too large', async () => {
  const api = fakeApi()
  const big = { p1: { v: { cpp: 'x'.repeat(301 * 1024) }, at: 1 } }
  const s = mem({ 'dsa-code': JSON.stringify(big), 'dsa-foundations': JSON.stringify(lesson()) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(st.state, 'toolarge')
  assert.equal(st.message, 'Saved code is too large to sync (301 KB). Export a backup instead.')
  assert.deepEqual(Object.keys(api.puts[0].changes), ['dsa-foundations'])
})

test('unchanged keys not pushed', async () => {
  const v = lesson()
  const api = fakeApi({ 'dsa-rust': { value: v, rev: 4, at: 100 } })
  // Key order differs after a database round trip; that is not a change.
  const s = mem({ 'dsa-rust': JSON.stringify({ lessons: { a: { passedAt: 10 } } }) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(api.puts.length, 0)
  assert.equal(st.state, 'idle')
  assert.deepEqual(st.changed, [])
  assert.equal(JSON.parse(s.m['dsa-sync-meta'])['dsa-rust'].rev, 4)
})

test('a local edit after a sync is pushed with the stored rev', async () => {
  const api = fakeApi()
  const s = mem({ 'dsa-foundations': JSON.stringify(lesson()) })
  let t = 1000
  const c = mk(api, s, () => t)
  await c.pullMergePush()
  t = 9000
  s.m['dsa-foundations'] = JSON.stringify({ lessons: { a: { passedAt: 10 }, b: { passedAt: 30 } } })
  await c.pullMergePush()
  assert.equal(api.puts.length, 2)
  assert.equal(api.puts[1].changes['dsa-foundations'].baseRev, 1)
  assert.deepEqual(Object.keys(api.keys['dsa-foundations'].value.lessons), ['a', 'b'])
})

test('401 is an error state, nothing is touched', async () => {
  const api = fakeApi()
  api.getSync = async () => { throw err(401, 'Sign in first.') }
  const s = mem({ 'dsa-foundations': JSON.stringify(lesson()) })
  const st = await mk(api, s).pullMergePush()
  assert.equal(st.state, 'error')
  assert.equal(st.signedOut, true)
})

test('adoptRemote replaces local values and records revs', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 3, at: 100 } })
  const s = mem({ 'dsa-rust': JSON.stringify({ lessons: { z: {} } }), 'dsa-foundations': JSON.stringify(lesson()), 'dsa-settings': '{"theme":"dark"}' })
  const c = mk(api, s)
  const remote = (await api.getSync()).keys
  const changed = c.adoptRemote(remote)
  assert.deepEqual(JSON.parse(s.m['dsa-rust']), lesson())
  assert.equal(s.m['dsa-foundations'], undefined)     // not in the account: cleared
  assert.equal(s.m['dsa-settings'], '{"theme":"dark"}')   // settings are kept when the account has none
  assert.ok(changed.includes('dsa-rust'))
  assert.equal(JSON.parse(s.m['dsa-sync-meta'])['dsa-rust'].rev, 3)
})

test('overwriteRemote makes the account match this browser', async () => {
  const api = fakeApi({ 'dsa-rust': { value: lesson(), rev: 3, at: 100 }, 'dsa-status': { value: { p: 'solved' }, rev: 1, at: 1 } })
  const s = mem({ 'dsa-rust': JSON.stringify({ lessons: { z: { passedAt: 1 } } }) })
  const st = await mk(api, s).overwriteRemote()
  assert.equal(st.state, 'idle')
  assert.deepEqual(api.keys['dsa-rust'].value, { lessons: { z: { passedAt: 1 } } })
  assert.deepEqual(api.keys['dsa-status'].value, {})
})
