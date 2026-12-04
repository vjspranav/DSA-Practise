import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeLocal, suggest, describe } from '../src/onboarding/summary.js'
import { LESSONS as REVISE } from '../src/data/foundations/index.js'
import { LESSONS as LEARN } from '../src/data/cpp-learn/index.js'

const mem = obj => ({ getItem: k => (k in obj ? JSON.stringify(obj[k]) : null) })
const passed = (lessons, n) => ({ lessons: Object.fromEntries(lessons.slice(0, n).map(l => [l.id, { passedAt: 1700000000000 }])) })

test('empty', () => {
  const s = summarizeLocal(mem({}))
  assert.equal(s.has, false)
  assert.equal(suggest(s), null)
})

test('revise heavy', () => {
  const s = summarizeLocal(mem({ 'dsa-foundations': passed(REVISE, 50) }))
  assert.equal(s.has, true)
  assert.equal(s.parts.find(p => p.id === 'cpp-revise').done, 50)
  assert.equal(suggest(s).goal, 'problems')
})

test('learn only', () => {
  const s = summarizeLocal(mem({ 'dsa-cpp-learn': passed(LEARN, 10) }))
  assert.equal(suggest(s).goal, 'cpp-learn')
})

test('counts problems', () => {
  const status = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${i}`, 'solved']))
  const s = summarizeLocal(mem({ 'dsa-status': { ...status, x: 'revise' } }), { problemsTotal: 50 })
  const p = s.parts.find(x => x.id === 'problems')
  assert.equal(p.done, 9)
  assert.equal(p.total, 50)
  assert.equal(suggest(s).goal, 'problems')
})

test('light revise suggests nothing; describe reads plainly', () => {
  const s = summarizeLocal(mem({ 'dsa-foundations': passed(REVISE, 3) }))
  assert.equal(suggest(s), null)
  assert.match(describe(s, 1700000000000 + 3 * 86400000), /^C\+\+ Revise 3 of \d+, last opened 3 days ago$/)
})

test('counts problems stored as { v, at } entries and old bare values', () => {
  const s = summarizeLocal(mem({ 'dsa-status': { a: { v: 'complete', at: 1 }, b: 'complete', c: { v: 'in-progress', at: 2 } } }), { problemsTotal: 10 })
  assert.equal(s.parts.find(p => p.id === 'problems').done, 2)
})
