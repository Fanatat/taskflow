import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const output = new URL('../../../.vercel/output/', import.meta.url)
const fn = new URL('functions/index.func/', output)
await mkdir(fn, { recursive: true })

await build({
  entryPoints: [fileURLToPath(new URL('../src/vercel.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('index.cjs', fn)),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
})

const config = {
  version: 3,
  routes: [
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/', transforms: [{ type: 'request.path', op: 'set', args: '/$1' }] },
  ],
}
const runtime = { runtime: 'nodejs22.x', handler: 'index.cjs', launcherType: 'Nodejs' }

await Promise.all([
  writeFile(new URL('config.json', output), JSON.stringify(config, null, 2)),
  writeFile(new URL('.vc-config.json', fn), JSON.stringify(runtime, null, 2)),
])
