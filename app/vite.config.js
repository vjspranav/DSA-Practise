import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cp, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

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
  plugins: [react(), copyPyodide()],
  server: {
    proxy: apiProxy,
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
