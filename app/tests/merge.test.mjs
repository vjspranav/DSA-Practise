import test from 'node:test'
import assert from 'node:assert/strict'
import { SYNC_KEYS, mergeKey, mergeLesson, mergeEntries, tooLarge, keyBytes, MAX_KEY_BYTES } from '../src/sync/merge.js'

const rec = o => ({ code: null, misses: 0, passedAt: null, redo: null, redoCode: null, redoMisses: 0, redoPassed: false, ...o })

test('SYNC_KEYS is the allowlist', () => {
  assert.deepEqual(SYNC_KEYS, ['dsa-foundations', 'dsa-rust', 'dsa-cpp-learn', 'dsa-code', 'dsa-status', 'dsa-settings'])
})

test('keeps pass and newer code', () => {
  const r = mergeLesson(rec({ passedAt: 100, code: 'old', at: 100 }), rec({ passedAt: null, code: 'new', at: 200 }))
  assert.equal(r.passedAt, 100)
  assert.equal(r.code, 'new')
})

test('earliest pass wins with its redo', () => {
  const a = rec({ passedAt: 300, redo: { dueAt: 999, step: 0 } })
  const b = rec({ passedAt: 100, redo: { dueAt: 555, step: 1 } })
  for (const r of [mergeLesson(a, b), mergeLesson(b, a)]) {
    assert.equal(r.passedAt, 100)
    assert.deepEqual(r.redo, { dueAt: 555, step: 1 })
  }
})

test('misses max', () => {
  assert.equal(mergeLesson(rec({ misses: 2 }), rec({ misses: 5 })).misses, 5)
  assert.equal(mergeLesson(rec({ redoMisses: 7 }), rec({ redoMisses: 1 })).redoMisses, 7)
})

test('record without at is older', () => {
  const r = mergeLesson(rec({ passedAt: 50, code: 'legacy' }), rec({ code: 'fresh', at: 1 }))
  assert.equal(r.code, 'fresh')
  assert.equal(r.passedAt, 50)
})

test('legacy records without at on both sides lose nothing', () => {
  const r = mergeLesson(rec({ passedAt: 50, code: 'a', misses: 1 }), rec({ code: 'b', misses: 3 }))
  assert.equal(r.passedAt, 50)
  assert.ok(r.code === 'a' || r.code === 'b')
  assert.equal(r.misses, 3)
  assert.deepEqual(r, mergeLesson(rec({ code: 'b', misses: 3 }), rec({ passedAt: 50, code: 'a', misses: 1 })))
})

test('never drops non-empty code', () => {
  const r = mergeLesson(rec({ code: 'int main(){}', at: 100 }), rec({ code: null, at: 200 }))
  assert.equal(r.code, 'int main(){}')
  const s = mergeLesson(rec({ redoCode: 'x', at: 1 }), rec({ redoCode: '  ', at: 2 }))
  assert.equal(s.redoCode, 'x')
})

test('unknown lesson fields are preserved', () => {
  const r = mergeLesson(rec({ extra: 1, at: 1 }), rec({ other: 2, at: 2 }))
  assert.equal(r.extra, 1)
  assert.equal(r.other, 2)
})

test('lesson merge is commutative and idempotent', () => {
  const a = rec({ passedAt: 100, code: 'a', at: 5, misses: 1, redo: { dueAt: 1, step: 0 } })
  const b = rec({ passedAt: 100, code: 'b', at: 5, misses: 4, redo: { dueAt: 2, step: 1 } })
  assert.deepEqual(mergeLesson(a, b), mergeLesson(b, a))
  const m = mergeLesson(a, b)
  assert.deepEqual(mergeLesson(m, m), m)
  assert.deepEqual(mergeLesson(a, a), a)
})

test('lesson only on one side is kept', () => {
  const r = mergeKey('dsa-foundations',
    { value: { lessons: { l1: rec({ passedAt: 1 }) } }, at: 1 },
    { value: { lessons: { l2: rec({ passedAt: 2 }) } }, at: 2 })
  assert.equal(r.lessons.l1.passedAt, 1)
  assert.equal(r.lessons.l2.passedAt, 2)
})

test('store prefs from newer key', () => {
  const l = { value: { open: 'a', last: 'x', lessons: {} }, at: 10 }
  const r = { value: { open: 'b', last: 'y', lessons: {} }, at: 20 }
  const m = mergeKey('dsa-foundations', l, r)
  assert.equal(m.open, 'b'); assert.equal(m.last, 'y')
  const m2 = mergeKey('dsa-foundations', r, l)
  assert.deepEqual(m, m2)
})

test('rust and cpp-learn stores merge per lesson too, unknown store fields kept', () => {
  for (const k of ['dsa-rust', 'dsa-cpp-learn']) {
    const m = mergeKey(k,
      { value: { zzz: 1, lessons: { a: rec({ passedAt: 5 }) } }, at: 1 },
      { value: { lessons: { a: rec({ code: 'c', at: 9 }) } }, at: 2 })
    assert.equal(m.lessons.a.passedAt, 5); assert.equal(m.lessons.a.code, 'c'); assert.equal(m.zzz, 1)
  }
})

test('absent side returns the other', () => {
  const v = { lessons: { a: rec({ passedAt: 1 }) } }
  assert.deepEqual(mergeKey('dsa-rust', { value: v, at: 1 }, { value: null, at: 0 }), v)
  assert.deepEqual(mergeKey('dsa-rust', { value: undefined, at: 0 }, { value: v, at: 1 }), v)
})

test('entries newer wins, keys from both kept', () => {
  const m = mergeEntries({ p1: { v: 'a', at: 1 }, p2: { v: 'x', at: 1 } }, { p1: { v: 'b', at: 2 }, p3: { v: 'z', at: 1 } })
  assert.equal(m.p1.v, 'b'); assert.equal(m.p2.v, 'x'); assert.equal(m.p3.v, 'z')
  assert.deepEqual(m, mergeEntries({ p1: { v: 'b', at: 2 }, p3: { v: 'z', at: 1 } }, { p1: { v: 'a', at: 1 }, p2: { v: 'x', at: 1 } }))
})

test('old string entry', () => {
  assert.equal(mergeEntries({ p1: 'a' }, { p1: { v: 'b', at: 2 } }).p1.v, 'b')
  assert.equal(mergeEntries({ p1: { v: 'b', at: 2 } }, { p1: 'a' }).p1.v, 'b')
  assert.equal(mergeEntries({ p1: 'a' }, {}).p1, 'a')
})

test('problem code merges per language and never drops non-empty code', () => {
  const m = mergeEntries(
    { p1: { v: { cpp: 'int main(){}', python: 'print(1)' }, at: 1 } },
    { p1: { v: { cpp: '', java: 'class A{}' }, at: 2 } })
  assert.equal(m.p1.v.cpp, 'int main(){}')
  assert.equal(m.p1.v.python, 'print(1)')
  assert.equal(m.p1.v.java, 'class A{}')
  assert.equal(m.p1.at, 2)
})

test('legacy dsa-code (plain lang map, no at) merges without loss', () => {
  const m = mergeKey('dsa-code',
    { value: { p1: { cpp: 'a' } }, at: 0 },
    { value: { p1: { v: { cpp: 'b' }, at: 3 }, p2: { python: 'q' } }, at: 3 })
  assert.equal(m.p1.v.cpp, 'b'); assert.deepEqual(m.p2, { python: 'q' })
})

test('clearing a status sticks: newer null beats older value', () => {
  assert.equal(mergeEntries({ p: { v: 'revise', at: 1 } }, { p: { v: null, at: 2 } }).p.v, null)
  assert.equal(mergeEntries({ p: { v: null, at: 2 } }, { p: { v: 'revise', at: 1 } }).p.v, null)
  assert.equal(mergeKey('dsa-status', { value: { p: { v: 'revise', at: 1 } }, at: 1 }, { value: { p: { v: null, at: 2 } }, at: 2 }).p.v, null)
})

test('entering redo stamps a reset and the reset survives a merge', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/workbench/progress.js', import.meta.url), 'utf8')
  const line = src.split('\n').find(l => l.includes('return fresh ?'))
  assert.match(line, /redoEpoch: now\(\)/); assert.match(line, /at: now\(\)/)   // enteringRedo's reset record carries both stamps
  const before = rec({ passedAt: 100, redo: { dueAt: 5, step: 0 }, redoCode: 'old attempt', redoMisses: 2, redoPassed: true, at: 10 })
  const after = { ...before, redoCode: null, redoMisses: 0, redoPassed: false, redoEpoch: 20, at: 20 }   // what enteringRedo returns
  for (const m of [mergeLesson(before, after), mergeLesson(after, before)]) {
    assert.equal(m.redoCode, null); assert.equal(m.redoMisses, 0); assert.equal(m.redoPassed, false); assert.equal(m.passedAt, 100)
  }
})

test('mergeEntries is commutative and idempotent, including equal-at ties', () => {
  const x = { p1: { v: { cpp: 'a' }, at: 5 }, p2: { v: 'complete', at: 3 }, p3: 'legacy' }
  const y = { p1: { v: { cpp: 'b', py: 'q' }, at: 5 }, p2: { v: null, at: 3 }, p4: { v: 'x', at: 1 } }
  assert.deepEqual(mergeEntries(x, y), mergeEntries(y, x))
  const m = mergeEntries(x, y)
  assert.deepEqual(mergeEntries(m, m), m)
  assert.deepEqual(mergeEntries(m, x), mergeEntries(x, m))
})

test('mergeKey is commutative and idempotent', () => {
  const l = { value: { open: 'a', lessons: { l1: rec({ passedAt: 1, code: 'x', at: 2 }) } }, at: 7 }
  const r = { value: { open: 'b', lessons: { l1: rec({ code: 'y', at: 2, misses: 3 }), l2: rec({ passedAt: 4 }) } }, at: 7 }
  for (const k of ['dsa-foundations', 'dsa-settings']) {
    assert.deepEqual(mergeKey(k, l, r), mergeKey(k, r, l))
    const m = mergeKey(k, l, r)
    assert.deepEqual(mergeKey(k, { value: m, at: 7 }, { value: m, at: 7 }), m)
  }
  const e1 = { value: { p: { v: { cpp: 'a' }, at: 1 } }, at: 1 }, e2 = { value: { p: { v: { cpp: 'b' }, at: 1 } }, at: 1 }
  assert.deepEqual(mergeKey('dsa-code', e1, e2), mergeKey('dsa-code', e2, e1))
})

test('settings whole key: newer at wins', () => {
  assert.deepEqual(mergeKey('dsa-settings', { value: { a: 1 }, at: 5 }, { value: { b: 2 }, at: 9 }), { b: 2 })
  assert.deepEqual(mergeKey('dsa-settings', { value: { a: 1 }, at: 9 }, { value: { b: 2 }, at: 5 }), { a: 1 })
})

test('300 KB per-key limit is detectable', () => {
  assert.equal(MAX_KEY_BYTES, 300 * 1024)
  assert.equal(tooLarge({ c: 'x'.repeat(1000) }), false)
  assert.equal(tooLarge({ c: 'x'.repeat(MAX_KEY_BYTES) }), true)
  assert.ok(keyBytes({ c: 'é'.repeat(10) }) > 20)
})
