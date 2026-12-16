import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { precacheFiles, precacheVersion, runtimeFiles, stampWorker } from './build/precache.js'

// Copy Pyodide runtime files to dist so they're served from the same origin.
// Vite doesn't bundle node_modules that are excluded from optimizeDeps (WASM).
function copyPyodide() {
  return {
    name: 'copy-pyodide',
    async writeBundle(options) {
      const dest = join(options.dir, 'node_modules', 'pyodide')
      await mkdir(dest, { recursive: true })
      const files = [
        'pyodide-lock.json',
        'pyodide.asm.js',
        'pyodide.asm.wasm',
        'python_stdlib.zip',
      ]
      await Promise.all(
        files.map(f => cp(
          join('node_modules', 'pyodide', f),
          join(dest, f),
          { force: true }
        ))
      )
    },
  }
}

// Offline support: after the build, list the files the service worker caches on install (dist/sw-precache.json)
// and stamp a content version into the worker so its bytes change exactly when the app does.
async function walk(dir) {
  const out = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p)
  }
  return out
}
function swPrecache() {
  let outDir = 'dist'
  return {
    name: 'sw-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(c) { outDir = c.build.outDir },
    async closeBundle() {
      const all = (await walk(outDir)).map(f => relative(outDir, f).split(sep).join('/'))
      const files = precacheFiles(all)
      // The worker itself is part of the list but is stamped after hashing, so hash everything else.
      const entries = await Promise.all(files.filter(f => f !== '/coi-serviceworker.js').map(async f => [f, await readFile(join(outDir, f))]))
      const version = precacheVersion(entries)
      const rtEntries = await Promise.all(runtimeFiles(all).map(async f => [f, await readFile(join(outDir, f))]))
      const rtVersion = precacheVersion(rtEntries)
      const swPath = join(outDir, 'coi-serviceworker.js')
      await writeFile(swPath, stampWorker(await readFile(swPath, 'utf8'), version, rtVersion))
      await writeFile(join(outDir, 'sw-precache.json'), JSON.stringify({ version, rtVersion, files }, null, 2))
    },
  }
}

// Dev only: set DSA_DEV_API to the dev stack URL and VITE_API_URL=/api. The API sets host-only
// cookies (no Domain, Secure only when APP_ORIGIN is https), so they stick to localhost.
const devApi = process.env.DSA_DEV_API
const apiProxy = devApi
  ? {
      '/api': {
        target: devApi,
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api/, ''),
      },
    }
  : undefined

export default defineConfig({
  plugins: [react(), copyPyodide(), swPrecache()],
  server: {
    proxy: apiProxy,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  optimizeDeps: {
    include: ['JSCPP'],
    exclude: ['pyodide'],
  },
})
