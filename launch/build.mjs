import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const client = await build({
  entryPoints: ['client.js'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser'
})
const font = readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'base64')
const css = readFileSync('style.css', 'utf8').replace('INTER_FONT', font)
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/worker.mjs',
  'const css=' +
    JSON.stringify(css) +
    ',client=' +
    JSON.stringify(client.outputFiles[0].text) +
    ';\n' +
    readFileSync('worker.mjs', 'utf8')
)
