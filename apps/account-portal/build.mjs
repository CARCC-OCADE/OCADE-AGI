import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { build } from 'esbuild'

const root = import.meta.dirname
const client = await build({ entryPoints: [path.join(root, 'client.ts')], bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', minify: true, define: { 'process.env.NODE_ENV': '"production"' } })
const script = client.outputFiles[0].text
const style = await fs.readFile(path.join(root, 'styles.css'), 'utf8')
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,16)
const assets = { script, style, scriptPath: `/account/client-${hash(script)}.js`, stylePath: `/account/styles-${hash(style)}.css` }
const result = await build({ stdin: { contents: `import {createAccountWorker} from './worker.ts';export default createAccountWorker(${JSON.stringify(assets)});`, resolveDir: root, sourcefile: 'entry.mjs' }, bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022', minify: true })
await fs.mkdir(path.join(root, 'dist'), { recursive: true })
await fs.writeFile(path.join(root, 'dist/worker.mjs'), result.outputFiles[0].text)
console.log(JSON.stringify({ scriptPath: assets.scriptPath, stylePath: assets.stylePath, workerBytes: result.outputFiles[0].contents.length }))
