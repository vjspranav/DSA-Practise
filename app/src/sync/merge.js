// Pure merge rules for synced localStorage keys. No I/O, no clocks.
// Invariants: a pass is never lost; non-empty code is never replaced by empty code;
// unknown keys and fields are preserved; merge is commutative and idempotent.

export const SYNC_KEYS = ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status', 'dsa-settings']
export const LESSON_KEYS = ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn']
export const MAX_KEY_BYTES = 300 * 1024

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const atOf = x => (isObj(x) && typeof x.at === 'number' ? x.at : 0)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const empty = c => c == null || (typeof c === 'string' && c.trim() === '')

// The newer of two values by `at` (missing = 0); ties break on content so the choice is symmetric.
function pickNewer(a, b, atA, atB) {
  if (atA !== atB) return atA > atB ? [a, b] : [b, a]
  return JSON.stringify(a) >= JSON.stringify(b) ? [a, b] : [b, a]
}

// Size of a key's value as it would be stored/sent. Sync of a key stops above MAX_KEY_BYTES.
export function keyBytes(value) {
  const s = JSON.stringify(value) ?? ''
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length
}
export const tooLarge = value => keyBytes(value) > MAX_KEY_BYTES

// Code: the newer non-empty wins; empty never replaces non-empty.
function mergeCode(newer, older) {
  return empty(newer) && !empty(older) ? older : newer
}

const redoRank = r => (r.redo == null ? 1e9 : (r.redo.step ?? 0))

export function mergeLesson(a, b) {
  if (!isObj(a)) return b
  if (!isObj(b)) return a
  const [n, o] = pickNewer(a, b, atOf(a), atOf(b))
  const out = { ...o, ...n }
  out.code = mergeCode(n.code, o.code)
  out.redoCode = mergeCode(n.redoCode, o.redoCode)
  out.misses = Math.max(a.misses ?? 0, b.misses ?? 0)
  out.redoMisses = Math.max(a.redoMisses ?? 0, b.redoMisses ?? 0)
  const pa = typeof a.passedAt === 'number' ? a.passedAt : null
  const pb = typeof b.passedAt === 'number' ? b.passedAt : null
  if (pa != null || pb != null) {
    let src
    if (pa != null && pb != null) {
      if (pa !== pb) src = pa < pb ? a : b
      else if (redoRank(a) !== redoRank(b)) src = redoRank(a) > redoRank(b) ? a : b
      else src = JSON.stringify(a) >= JSON.stringify(b) ? a : b
    } else src = pa != null ? a : b
    out.passedAt = src.passedAt
    out.redo = src.redo ?? null
    out.redoPassed = !!(src.redoPassed)
  }
  // Entering a redo resets the redo buffer on purpose (progress.js stamps redoEpoch). The later reset wins as a group,
  // so the never-drop-code guard above does not resurrect the abandoned buffer.
  const ea = a.redoEpoch ?? 0, eb = b.redoEpoch ?? 0
  if (ea !== eb) {
    const w = ea > eb ? a : b
    out.redoCode = w.redoCode ?? null; out.redoMisses = w.redoMisses ?? 0; out.redoPassed = !!w.redoPassed
    out.redoEpoch = Math.max(ea, eb)
  }
  const at = Math.max(atOf(a), atOf(b))
  if (at) out.at = at
  return out
}

function mergeLessons(la, lb) {
  const a = isObj(la) ? la : {}, b = isObj(lb) ? lb : {}
  const out = {}
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    out[id] = id in a && id in b ? mergeLesson(a[id], b[id]) : (id in a ? a[id] : b[id])
  }
  return out
}

// dsa-code / dsa-status entries are { v, at }; older stores hold a bare value (no at, counts as 0).
const isWrapped = e => isObj(e) && typeof e.at === 'number' && 'v' in e
export const entryValue = e => (isWrapped(e) ? e.v : e)
export const entryAt = e => (isWrapped(e) ? e.at : 0)

function mergeEntryValue(newer, older) {
  if (isObj(newer) && isObj(older)) {           // dsa-code: { [lang]: code }
    const out = { ...older, ...newer }
    for (const k of Object.keys(out)) out[k] = mergeCode(newer[k], older[k])
    return out
  }
  return newer   // dsa-status: plain newer-wins, so clearing a status sticks
}

export function mergeEntries(a, b) {
  const ea = isObj(a) ? a : {}, eb = isObj(b) ? b : {}
  const out = {}
  for (const id of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
    if (!(id in ea)) { out[id] = eb[id]; continue }
    if (!(id in eb)) { out[id] = ea[id]; continue }
    if (same(ea[id], eb[id])) { out[id] = ea[id]; continue }   // idempotent, keeps a legacy bare shape untouched
    const [n, o] = pickNewer(ea[id], eb[id], entryAt(ea[id]), entryAt(eb[id]))
    out[id] = { v: mergeEntryValue(entryValue(n), entryValue(o)), at: Math.max(entryAt(ea[id]), entryAt(eb[id])) }
  }
  return out
}

// local / remote: { value, at } where value is the parsed JSON (or null/undefined if absent) and at is the key's write time.
export function mergeKey(key, local, remote) {
  const lv = local?.value, rv = remote?.value
  if (lv == null) return rv ?? null
  if (rv == null) return lv
  if (key === 'dsa-code' || key === 'dsa-status') return mergeEntries(lv, rv)
  const [n, o] = pickNewer(lv, rv, local?.at ?? 0, remote?.at ?? 0)
  if (LESSON_KEYS.includes(key) && isObj(lv) && isObj(rv)) {
    return { ...o, ...n, lessons: mergeLessons(lv.lessons, rv.lessons) }
  }
  return n
}
