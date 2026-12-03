// Done counts for every track, read from the persisted stores. The Learn and Rust stores only exist while their
// track is on screen, so the track menu reads what they saved. Pure: the storage object is passed in.
import { LESSONS as REVISE } from '../data/foundations/index.js'
import { LESSONS as LEARN } from '../data/cpp-learn/index.js'
import { LESSONS as RUST } from '../data/rust/index.js'

export const STORE_KEYS = { revise: 'dsa-foundations', learn: 'dsa-cpp-learn', rust: 'dsa-rust' }

// How many of `lessons` the saved JSON string `raw` marks passed. Unreadable or missing storage counts as 0.
export function countDone(raw, lessons) {
  let saved
  try { saved = JSON.parse(raw)?.lessons } catch { return 0 }
  if (!saved || typeof saved !== 'object') return 0
  return lessons.filter(l => saved[l.id]?.passedAt).length
}

export function readProgress(storage) {
  const get = k => { try { return storage.getItem(k) } catch { return null } }
  const one = (key, lessons) => ({ done: countDone(get(STORE_KEYS[key]), lessons), total: lessons.length })
  return { learn: one('learn', LEARN), revise: one('revise', REVISE), rust: one('rust', RUST) }
}
