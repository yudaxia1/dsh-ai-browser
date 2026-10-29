import { build } from 'esbuild'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
await mkdir(resolve(root, 'lib'), { recursive: true })
await build({
  entryPoints: [resolve(root, 'src/host/index.mjs')],
  outfile: resolve(root, 'lib/index.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['playwright-core', '@deepseek-ai/*'],
})
const client = await build({
  entryPoints: [resolve(root, 'src/host/client-entry.mjs')], bundle: true, write: false,
  platform: 'browser', format: 'cjs', target: 'es2022', external: ['react', '@deepseek-ai/*'],
})
await writeFile(resolve(root, 'lib/client.js'),
  `window.__ModuleLoader__.load({ id: "dsh-browser-studio", factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;\n${client.outputFiles[0].text}\nreturn module.exports;\n} });\n`)
await cp(resolve(root, 'src/client'), resolve(root, 'lib/public'), { recursive: true })
console.log('Built lib/index.mjs, lib/client.js and lib/public')
