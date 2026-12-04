// What this browser already holds, for onboarding's "found progress" step. Pure: the storage object is passed in.
import { readProgress, STORE_KEYS } from '../workbench/trackProgress.js'

export const STATUS_KEY = 'dsa-status'
// Keys that sync (and that "Start fresh" clears). dsa-settings is deliberately not here.
export const PROGRESS_KEYS = ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status']

const get = (storage, k) => { try { return storage.getItem(k) } catch { return null } }
const json = (storage, k) => { try { return JSON.parse(get(storage, k)) } catch { return null } }

function latestPass(storage) {
  let at = null
  for (const k of Object.values(STORE_KEYS)) {
    const lessons = json(storage, k)?.lessons
    if (!lessons || typeof lessons !== 'object') continue
    for (const r of Object.values(lessons)) if (typeof r?.passedAt === 'number' && (at === null || r.passedAt > at)) at = r.passedAt
  }
  return at
}

// A read-only storage over a GET /sync result ({ [key]: { value } }), so the account's progress can be summarised like a browser's.
export const storageFromKeys = keys => ({ getItem: k => (keys?.[k]?.value == null ? null : JSON.stringify(keys[k].value)) })

// problemsTotal: how many problems exist (the caller knows; the problem data is not importable from node).
export function summarizeLocal(storage, { problemsTotal = 0 } = {}) {
  const p = readProgress(storage)
  const status = json(storage, STATUS_KEY)
  const solved = status && typeof status === 'object'
    ? Object.values(status).map(e => (e && typeof e === 'object' && 'v' in e ? e.v : e)).filter(v => v === 'complete' || v === 'solved').length : 0
  const all = [
    { id: 'cpp-learn', ...p.learn },
    { id: 'cpp-revise', ...p.revise },
    { id: 'rust', ...p.rust },
    { id: 'problems', done: solved, total: Math.max(problemsTotal, solved) },
  ]
  const parts = all.filter(x => x.done > 0)
  return { has: parts.length > 0, parts, lastAt: parts.length ? latestPass(storage) : null }
}

export function suggest(summary) {
  const part = id => summary.parts.find(x => x.id === id)
  const rev = part('cpp-revise'), prob = part('problems'), learn = part('cpp-learn')
  if ((rev && rev.total && rev.done / rev.total >= 0.6) || (prob && prob.done > 5)) {
    return { goal: 'problems', reason: rev && rev.done / rev.total >= 0.6
      ? 'You are well into C++ Revise, so we suggest solving problems next.'
      : 'You have already solved several problems, so we suggest carrying on with them.' }
  }
  if (learn) return { goal: 'cpp-learn', reason: 'You have started C++ from zero, so we suggest carrying on there.' }
  return null
}

const NAMES = { 'cpp-learn': 'C++ from zero', 'cpp-revise': 'C++ Revise', rust: 'Rust' }
export function ago(at, now = Date.now()) {
  if (!at) return null
  const d = Math.floor((now - at) / 86400000)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  return `${d} days ago`
}
// "C++ Revise 34 of 78, Rust 12 of 210, 9 problems solved, last opened 3 days ago"
export function describe(summary, now = Date.now()) {
  const bits = summary.parts.map(x => x.id === 'problems'
    ? `${x.done} ${x.done === 1 ? 'problem' : 'problems'} solved` : `${NAMES[x.id]} ${x.done} of ${x.total}`)
  const when = ago(summary.lastAt, now)
  return bits.join(', ') + (when ? `, last opened ${when}` : '')
}
