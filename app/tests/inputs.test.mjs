import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadProblems } from '../scripts/lib/loadProblems.mjs'
import {
  toks, isInt, kindOf, parseText, convert, check, canonTree, treeFromTokens, treeToTokens, validateParam, formatValue,
} from '../src/problems/inputs/model.js'

const { PROBLEMS } = await loadProblems()
const typed = PROBLEMS.filter(p => p.params?.length)
const trim = s => s.replace(/\s+$/g, '')

test('every problem with a real custom mode has params; design classes do not', () => {
  const none = PROBLEMS.filter(p => !p.params).map(p => p.id).sort()
  assert.deepEqual(none, ['design-twitter', 'find-median-data-stream', 'kth-largest-stream', 'lfu-cache', 'lru-cache'])
  assert.equal(typed.length, PROBLEMS.length - none.length)
})

test('defaultCustomInput -> widget values -> convert() is identical, for every typed problem', () => {
  for (const p of typed) {
    const r = parseText(p, p.defaultCustomInput)
    assert.ok(r.ok, `${p.id}: ${r.note}`)
    assert.deepEqual(check(p, r.values), {}, `${p.id}: default input should validate`)
    assert.equal(trim(convert(p, r.values)), trim(p.defaultCustomInput), p.id)
  }
})

test('the converted default makes the same harness as the default text, in C++ and Python', () => {
  for (const p of typed) {
    const { values } = parseText(p, p.defaultCustomInput)
    const text = convert(p, values)
    for (const lang of ['Cpp', 'Python']) {
      assert.equal(p[`build${lang}Harness`]('custom', text), p[`build${lang}Harness`]('custom', p.defaultCustomInput), `${p.id} ${lang}`)
    }
  }
})

test('every typed problem has a custom harness that does something', () => {
  for (const p of typed) {
    assert.ok(!/Use run\/submit mode/.test(p.buildCppHarness('custom', p.defaultCustomInput)), p.id)
    assert.ok(!/Use run\/submit mode/.test(p.buildPythonHarness('custom', p.defaultCustomInput)), p.id)
  }
})

test('params only use known types, and layout names refer to params', () => {
  const types = new Set(['int', 'long', 'string', 'int[]', 'long[]', 'char[]', 'string[]', 'int[][]', 'char[][]', 'tree', 'list[]'])
  for (const p of typed) {
    for (const q of p.params) assert.ok(types.has(q.type), `${p.id}.${q.name}: ${q.type}`)
    for (const entry of p.layout ?? []) for (const n of entry.split(' ')) assert.ok(p.params.some(q => q.name === n.replace('#', '')), `${p.id} layout ${n}`)
  }
})

test('array paste formats', () => {
  assert.deepEqual(toks('[1,2,3]'), ['1', '2', '3'])
  assert.deepEqual(toks('1 2 3'), ['1', '2', '3'])
  assert.deepEqual(toks(' [ 1 , -2,\n3 ] '), ['1', '-2', '3'])
  assert.deepEqual(toks('["a","b"]'), ['a', 'b'])
  assert.deepEqual(toks(''), [])
  assert.ok(isInt('-12') && !isInt('1.5') && !isInt('') && !isInt('a'))
})

test('types map to widget kinds', () => {
  assert.deepEqual(['int', 'int[]', 'char[][]', 'tree', 'list[]'].map(kindOf), ['scalar', 'array', 'grid', 'tree', 'lists'])
})

test('tree level order: nulls, canonical form, trailing nulls dropped', () => {
  assert.deepEqual(canonTree(['1', 'null', '2', 'null', 'null']), ['1', 'null', '2'])
  assert.deepEqual(canonTree(toks('3 9 20 None None 15 7')), ['3', '9', '20', 'null', 'null', '15', '7'])
  assert.deepEqual(canonTree([]), [])
  assert.deepEqual(canonTree(['null']), [])
  const root = treeFromTokens(['1', '2', '3', '4'])
  assert.equal(root.l.l.v, '4')
  assert.deepEqual(treeToTokens(root), ['1', '2', '3', '4'])
  const t = { params: [{ name: 'root', type: 'tree' }] }
  assert.equal(formatValue(t.params[0], []), 'null')
  assert.deepEqual(validateParam(t.params[0], ['1', 'x']), ['Node values must be whole numbers'])
  assert.equal(validateParam(t.params[0], ['1', '-1']).length, 1)
  assert.deepEqual(validateParam(t.params[0], ['1', 'null', '2']), [])
})

test('layouts: length column, shared lines, grids and lists', () => {
  const byId = id => PROBLEMS.find(p => p.id === id)
  const mp = byId('magic-powder')
  const r = parseText(mp, '3 1\n2 1 4\n11 3 16')
  assert.deepEqual(r.values, { a: ['2', '1', '4'], b: ['11', '3', '16'], k: '1' })
  assert.equal(convert(mp, { a: ['2', '1'], b: ['5', '6'], k: '7' }), '2 7\n2 1\n5 6')
  assert.equal(parseText(mp, '3 1\n2 1 4').ok, false)

  const lca = byId('lca-binary-tree')
  assert.equal(convert(lca, { root: ['1', '2', 'null', '3'], p: '2', q: '3' }), '1 2 null 3\n2 3')
  assert.equal(parseText(lca, '1 2 3\n2').ok, false, 'second line needs two values')

  const mi = byId('merge-intervals')
  assert.equal(convert(mi, { intervals: [['1', '3'], ['2', '6']] }), '1 3\n2 6')
  assert.deepEqual(check(mi, { intervals: [['1', '3', '4']] }).intervals, ['Each row needs exactly 2 values'])

  const mr = byId('maximum-rectangle')
  assert.deepEqual(parseText(mr, '10100\n10111').values.matrix, [['1', '0', '1', '0', '0'], ['1', '0', '1', '1', '1']])
  assert.deepEqual(check(mr, { matrix: [['1', '2']] }).matrix, ["Cells are '0' or '1'"])

  const mk = byId('merge-k-sorted-lists')
  assert.deepEqual(parseText(mk, '1 4 5\n\n1 3').values.lists, [['1', '4', '5'], ['1', '3']])
  assert.equal(convert(mk, { lists: [['1', '2'], ['3']] }), '1 2\n3')
  assert.deepEqual(check(mk, { lists: [[]] }).lists, ['A list cannot be empty'])
})

test('validation: scalars, strings, char arrays', () => {
  const byId = id => PROBLEMS.find(p => p.id === id)
  const k = byId('koko-eating-bananas')
  assert.deepEqual(check(k, { piles: ['3', 'x'], h: '' }), { piles: ['Whole numbers only'], h: ['Required'] })
  assert.deepEqual(check(k, { piles: [], h: '1.5' }), { piles: ['Add at least one value'], h: ['Whole numbers only'] })
  const ts = byId('task-scheduler')
  assert.deepEqual(check(ts, { tasks: ['A', 'AB'], n: '2' }).tasks, ['One character'])
  const vp = byId('valid-parentheses')
  assert.deepEqual(check(vp, { s: 'a"b' }).s, ['Quotes and backslashes are not supported'])
  assert.deepEqual(check(vp, { s: '()[]' }), {})
})

test('unparseable text is reported, bad values still load so they can be fixed', () => {
  const k = PROBLEMS.find(p => p.id === 'koko-eating-bananas')
  const a = parseText(k, '3 6 7 11')
  assert.equal(a.ok, false)
  assert.match(a.note, /h/)
  const b = parseText(k, '3 x 7\nfoo')
  assert.equal(b.ok, true)
  assert.deepEqual(b.values.piles, ['3', 'x', '7'])
  assert.equal(parseText(k, '1 2\n3\nextra').ok, false)
})
