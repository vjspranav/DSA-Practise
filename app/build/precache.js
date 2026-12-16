// Which built files the service worker caches on install. Pure so it can be tested.
// Big runtimes (C++ compiler, Pyodide) are not precached: they are cached the first time they are used.
import { createHash } from 'node:crypto'

const SKIP_DIRS = ['wasm-clang/', 'node_modules/']
const SKIP_FILES = ['sw-precache.json', 'CNAME']

// `files` are paths relative to dist, with forward slashes. Returns the URL paths to precache, sorted.
export function precacheFiles(files) {
  return files
    .filter(f => !SKIP_DIRS.some(d => f.startsWith(d)) && !SKIP_FILES.includes(f) && !f.endsWith('.map'))
    .map(f => `/${f}`)
    .sort()
}

// Version = hash of the precached files' names and contents, so it changes exactly when the app does.
export function precacheVersion(entries) {
  const h = createHash('sha256')
  for (const [name, buf] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { h.update(name); h.update('\0'); h.update(buf) }
  return h.digest('hex').slice(0, 16)
}

// The big runtimes are cached on first use under a name that carries this hash, so a changed compiler or Pyodide
// is fetched again (and the old copy deleted on activate).
export const runtimeFiles = files => files.filter(f => f.startsWith('wasm-clang/') || f.startsWith('node_modules/pyodide/')).sort()

export const PLACEHOLDER = '__SW_VERSION__'
export const RT_PLACEHOLDER = '__RT_VERSION__'

export function stampWorker(source, version, rtVersion) {
  if (!source.includes(PLACEHOLDER)) throw new Error('service worker has no version placeholder')
  let out = source.split(PLACEHOLDER).join(version)
  if (rtVersion !== undefined) {
    if (!out.includes(RT_PLACEHOLDER)) throw new Error('service worker has no runtime version placeholder')
    out = out.split(RT_PLACEHOLDER).join(rtVersion)
  }
  return out
}
