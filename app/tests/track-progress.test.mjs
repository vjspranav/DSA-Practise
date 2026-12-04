import test from 'node:test'
import assert from 'node:assert/strict'
import { countDone, readProgress } from '../src/workbench/trackProgress.js'
import { LESSONS as REVISE } from '../src/data/foundations/index.js'
import { LESSONS as LEARN } from '../src/data/cpp-learn/index.js'

const mem = obj => ({ getItem: k => obj[k] ?? null })

test('countDone counts passed lessons only', () => {
  const raw = JSON.stringify({ lessons: { [REVISE[0].id]: { passedAt: 5 }, [REVISE[1].id]: { passedAt: null }, nope: { passedAt: 9 } } })
  assert.equal(countDone(raw, REVISE), 1)
})

test('countDone is 0 for missing or broken storage', () => {
  assert.equal(countDone(null, REVISE), 0)
  assert.equal(countDone('{oops', REVISE), 0)
  assert.equal(countDone('{}', REVISE), 0)
})

test('readProgress reads each store with its lesson total', () => {
  const p = readProgress(mem({ 'dsa-cpp-learn': JSON.stringify({ lessons: { [LEARN[0].id]: { passedAt: 1 }, [LEARN[1].id]: { passedAt: 2 } } }) }))
  assert.deepEqual(p.learn, { done: 2, total: LEARN.length })
  assert.equal(p.revise.done, 0)
  assert.equal(p.rust.done, 0)
  assert.ok(p.revise.total > 0 && p.rust.total > 0)
})

test('readProgress survives a throwing storage', () => {
  assert.equal(readProgress({ getItem() { throw new Error('blocked') } }).learn.done, 0)
})
