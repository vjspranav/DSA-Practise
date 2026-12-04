// The sync pass: pull, merge (merge.js), write what changed locally, push what differs. Pure of React and the network
// layer: `api` and `storage` are passed in so tests use fakes.
// Per-key bookkeeping lives in `dsa-sync-meta` (device-local): { [key]: { at, rev, hash, cur } }
//   hash = value last in step with the server, cur = value last seen locally, at = when cur appeared, rev = server rev.
//   cur !== hash means the key has changes the server does not have yet (offline, or a push that failed).
import { SYNC_KEYS, mergeKey, keyBytes, MAX_KEY_BYTES } from './merge.js'

export const META_KEY = 'dsa-sync-meta'

// JSON with sorted keys: a database round trip reorders object keys, which is not a change.
export function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  return JSON.stringify(v) ?? 'null'
}
export function hashOf(v) {
  const s = canon(v)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return `${s.length}:${h.toString(16)}`
}

const isOffline = e => !!e && (e.status === 0 || e.name === 'TypeError')
const kb = n => Math.round(n / 1024)

export function createSyncClient({ api, storage, now = Date.now, deviceId, keys = SYNC_KEYS }) {
  let status = { state: 'idle' }
  let running = null
  let again = false
  let timer = null

  const readMeta = () => { try { const m = JSON.parse(storage.getItem(META_KEY)); return m && typeof m === 'object' ? m : {} } catch { return {} } }
  const writeMeta = m => { try { storage.setItem(META_KEY, JSON.stringify(m)) } catch { /* storage full or blocked */ } }
  const readLocal = k => { try { const raw = storage.getItem(k); return raw == null ? null : JSON.parse(raw) } catch { return null } }
  const writeLocal = (k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true } catch { return false } }
  const set = s => (status = s)

  // A key whose value differs from what was last seen got written since: it is stamped `at = now`.
  function stamp(meta, k, local) {
    if (local == null) return
    const h = hashOf(local)
    const m = meta[k]
    if (!m) meta[k] = { at: 0, rev: 0, hash: '', cur: h }     // first sight: unknown write time counts as oldest
    else if (m.cur !== h) { m.cur = h; m.at = now() }
  }

  async function oncePass(meta) {
    const remote = (await api.getSync(deviceId)).keys || {}
    const merged = {}, changed = []
    for (const k of keys) {
      const local = readLocal(k)
      stamp(meta, k, local)
      const r = remote[k]
      if (local == null && r?.value == null) continue
      // Identical sides need no merge (merging can normalise record shapes, which would look like a change).
      const value = local != null && r?.value != null && canon(local) === canon(r.value)
        ? local : mergeKey(k, { value: local, at: meta[k]?.at ?? 0 }, { value: r?.value, at: r?.at ?? 0 })
      if (value == null) continue
      merged[k] = value
      if (local == null || canon(value) !== canon(local)) {
        if (writeLocal(k, value)) changed.push(k)
      }
    }
    const changes = {}, tooLargeKeys = []
    for (const k of Object.keys(merged)) {
      const r = remote[k]
      if (r && canon(merged[k]) === canon(r.value)) {
        const h = hashOf(merged[k])
        meta[k] = { at: r.at ?? meta[k]?.at ?? 0, rev: r.rev ?? 0, hash: h, cur: h }
        continue
      }
      const bytes = keyBytes(merged[k])
      if (bytes > MAX_KEY_BYTES) { tooLargeKeys.push([k, bytes]); continue }
      changes[k] = { value: merged[k], baseRev: r?.rev ?? 0 }
      meta[k] = { ...(meta[k] || {}), cur: hashOf(merged[k]), at: meta[k]?.at ?? 0, rev: meta[k]?.rev ?? 0, hash: meta[k]?.hash ?? '' }
    }
    let conflicts = []
    if (Object.keys(changes).length) {
      const res = await api.putSync({ device: deviceId, changes })
      conflicts = res.conflicts || []
      for (const k of Object.keys(changes)) {
        if (conflicts.includes(k)) continue
        const h = hashOf(merged[k])
        meta[k] = { at: now(), rev: res.revs?.[k] ?? changes[k].baseRev + 1, hash: h, cur: h }
      }
    }
    return { changed, conflicts, tooLargeKeys }
  }

  async function run() {
    const meta = readMeta()
    const changed = new Set()
    try {
      let out
      for (let attempt = 0; attempt < 2; attempt++) {
        out = await oncePass(meta)
        out.changed.forEach(k => changed.add(k))
        if (!out.conflicts.length) break
      }
      const at = now()
      if (out.conflicts.length) return set({ state: 'error', message: 'Another device changed your progress at the same moment. It will sync again shortly.', changed: [...changed] })
      if (out.tooLargeKeys.length) {
        const [k, bytes] = out.tooLargeKeys[0]
        const what = k === 'dsa-code' ? 'Saved code' : 'Your progress'
        return set({ state: 'toolarge', at, message: `${what} is too large to sync (${kb(bytes)} KB). Export a backup instead.`, changed: [...changed] })
      }
      return set({ state: 'idle', at, changed: [...changed] })
    } catch (e) {
      if (isOffline(e)) return set({ state: 'offline', message: 'Offline. Changes will sync later.', changed: [...changed] })
      return set({ state: 'error', message: e?.message || 'Sync failed.', signedOut: e?.status === 401, changed: [...changed] })
    } finally {
      writeMeta(meta)
    }
  }

  // Runs one pass; a call during a pass asks for one more pass after it, and gets that result.
  function pullMergePush() {
    if (running) { again = true; return running }
    set({ ...status, state: 'syncing' })
    running = (async () => {
      let last = await run()
      const all = new Set(last.changed)
      while (again) { again = false; last = await run(); last.changed?.forEach(k => all.add(k)) }
      return set({ ...last, changed: [...all] })
    })().finally(() => { running = null })
    return running
  }

  function schedulePush(ms = 3000) {
    clearTimeout(timer)
    timer = setTimeout(() => { pullMergePush() }, ms)
  }

  // "Use my account": this browser's synced values become the account's. Settings stay when the account has none.
  function adoptRemote(remote) {
    const meta = readMeta(), changed = [], values = {}
    for (const k of keys) {
      const r = remote[k]
      if (r?.value != null) {
        values[k] = JSON.stringify(r.value)
        if (canon(readLocal(k)) !== canon(r.value)) changed.push(k)
        writeLocal(k, r.value)
        const h = hashOf(r.value)
        meta[k] = { at: r.at ?? 0, rev: r.rev ?? 0, hash: h, cur: h }
      } else if (k !== 'dsa-settings') {
        if (storage.getItem(k) != null) changed.push(k)
        values[k] = null
        try { storage.removeItem(k) } catch { /* blocked */ }
        delete meta[k]
      }
    }
    writeMeta(meta)
    // `values` (key -> stored string, null = removed) rides along unenumerably so callers can re-apply it.
    Object.defineProperty(changed, 'values', { value: values })
    return changed
  }

  // "Use this browser": the account's synced values become this browser's.
  async function overwriteRemote() {
    const meta = readMeta()
    try {
      const remote = (await api.getSync(deviceId)).keys || {}
      const changes = {}
      for (const k of keys) {
        const local = readLocal(k)
        const r = remote[k]
        if (local != null) { stamp(meta, k, local); changes[k] = { value: local, baseRev: r?.rev ?? 0 } }
        else if (r && k !== 'dsa-settings') changes[k] = { value: {}, baseRev: r.rev ?? 0 }
      }
      for (const [k, c] of Object.entries(changes)) if (keyBytes(c.value) > MAX_KEY_BYTES) delete changes[k]
      const res = Object.keys(changes).length ? await api.putSync({ device: deviceId, changes }) : { revs: {}, conflicts: [] }
      for (const k of Object.keys(changes)) {
        if (res.conflicts?.includes(k)) continue
        const h = hashOf(changes[k].value)
        meta[k] = { at: now(), rev: res.revs?.[k] ?? changes[k].baseRev + 1, hash: h, cur: h }
      }
      if (res.conflicts?.length) return set({ state: 'error', message: 'Your account changed while we were saving. Try again.' })
      return set({ state: 'idle', at: now() })
    } catch (e) {
      return set(isOffline(e) ? { state: 'offline', message: 'Offline. Try again when you are connected.' } : { state: 'error', message: e?.message || 'Sync failed.' })
    } finally {
      writeMeta(meta)
    }
  }

  return { pullMergePush, schedulePush, status: () => status, adoptRemote, overwriteRemote }
}
