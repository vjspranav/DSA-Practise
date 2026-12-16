import { test } from 'node:test'
import assert from 'node:assert/strict'
import { precacheFiles, precacheVersion, runtimeFiles, stampWorker, PLACEHOLDER, RT_PLACEHOLDER } from '../build/precache.js'

const built = ['index.html', 'assets/index-abc.js', 'assets/index-abc.css', 'assets/index-abc.js.map', 'favicon.svg', 'icon-512.png',
  'coi-serviceworker.js', 'sw-precache.json', 'CNAME', 'wasm-clang/clang', 'wasm-clang/worker.js', 'node_modules/pyodide/pyodide.asm.wasm']

test('precache list has index.html and every asset, and skips the big runtimes', () => {
  const list = precacheFiles(built)
  for (const f of ['/index.html', '/assets/index-abc.js', '/assets/index-abc.css', '/favicon.svg', '/icon-512.png', '/coi-serviceworker.js']) assert.ok(list.includes(f), f)
  assert.ok(!list.some(f => f.startsWith('/wasm-clang/') || f.startsWith('/node_modules/')))
  assert.ok(!list.includes('/sw-precache.json') && !list.includes('/CNAME') && !list.some(f => f.endsWith('.map')))
})

test('version changes with content and not with order', () => {
  const a = precacheVersion([['index.html', Buffer.from('a')], ['x.js', Buffer.from('b')]])
  assert.equal(a, precacheVersion([['x.js', Buffer.from('b')], ['index.html', Buffer.from('a')]]))
  assert.notEqual(a, precacheVersion([['index.html', Buffer.from('a')], ['x.js', Buffer.from('c')]]))
})

test('stampWorker replaces every placeholder and refuses a worker without one', () => {
  const out = stampWorker(`const V = '${PLACEHOLDER}'; // ${PLACEHOLDER}`, 'v1')
  assert.equal(out, "const V = 'v1'; // v1")
  assert.throws(() => stampWorker('nothing', 'v1'))
})

test('runtime version changes when a pyodide or wasm-clang file changes, and not for app files', () => {
  const all = ['index.html', 'assets/a.js', 'node_modules/pyodide/pyodide.asm.js', 'wasm-clang/worker.js']
  assert.deepEqual(runtimeFiles(all), ['node_modules/pyodide/pyodide.asm.js', 'wasm-clang/worker.js'])
  const v = body => precacheVersion(runtimeFiles(all).map(f => [f, Buffer.from(f.includes('pyodide') ? body : 'w')]))
  assert.equal(v('1'), v('1'))
  assert.notEqual(v('1'), v('2'))
})

test('stampWorker stamps the runtime placeholder too', () => {
  const out = stampWorker(`'${PLACEHOLDER}' 'dsa-runtime-${RT_PLACEHOLDER}'`, 'v1', 'r1')
  assert.equal(out, "'v1' 'dsa-runtime-r1'")
  assert.throws(() => stampWorker(`'${PLACEHOLDER}'`, 'v1', 'r1'))
})
