// What the service worker has cached for offline use. The runtime cache name starts with the prefix in public/coi-serviceworker.js.
export const RUNTIME_PREFIX = 'dsa-runtime-'
const PROBES = { cpp: '/wasm-clang/sysroot.tar', python: '/node_modules/pyodide/pyodide.asm.wasm' }

// -> { cpp: bool, python: bool }. All false where there is no Cache Storage or no worker.
export async function offlineStatus(cacheStorage = globalThis.caches) {
  const out = { cpp: false, python: false }
  try {
    if (!cacheStorage) return out
    const name = (await cacheStorage.keys()).find(n => n.startsWith(RUNTIME_PREFIX))
    if (!name) return out
    const cache = await cacheStorage.open(name)
    for (const [k, path] of Object.entries(PROBES)) out[k] = !!(await cache.match(path))
  } catch { /* storage blocked */ }
  return out
}

export function offlineLine(s) {
  const part = (name, ok) => (ok ? `${name} ✓` : `${name} (after first run)`)
  return `Works offline: ${part('C++', s?.cpp)} · ${part('Python', s?.python)}`
}
