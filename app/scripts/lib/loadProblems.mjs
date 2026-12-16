// Bundles src/data/problems (some files are .jsx) into one ESM module so plain node can import the
// problem data in tests and scripts. React stays external and resolves from app/node_modules.
import { build } from 'rolldown'
import { mkdirSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export async function loadProblems(entry = 'src/data/problems/index.js') {
  const dir = path.join(appDir, 'node_modules/.cache/dsa-problems')
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `bundle-${process.pid}-${Date.now()}.mjs`)
  await build({
    input: path.join(appDir, entry), cwd: appDir,
    output: { file, format: 'esm' }, external: [/^react/], platform: 'node', logLevel: 'silent',
  })
  return import(pathToFileURL(file).href)
}
