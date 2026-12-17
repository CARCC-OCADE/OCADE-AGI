import { ADDONS } from './app/madee-core.js'
import sharp from 'sharp'
import { html } from './story/page.mjs'
import { appHtml } from './app/page.mjs'
import { build, transform } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const client = await build({
  entryPoints: ['client.js'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser'
})
const appBundle = await build({
  entryPoints: ['app/app.js'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022'
})
const engineBundle = await build({ entryPoints: ['app/engine.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
// PDF tools (pdf-lib) load only when the Business studio opens.
const pdfBundle = await build({ entryPoints: ['app/pdf-tools.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
// MADEE's editor (CodeMirror) loads only when MADEE opens; three.js only when a MADEE project imports it. The
// preview sandbox has no network, so these libraries are handed to it as text and mapped with an import map.
const codeBundle = await build({ entryPoints: ['app/code-editor.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
const lib = contents => build({ stdin: { contents, resolveDir: '.', loader: 'js' }, bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', external: ['three'] })
const libs = {
  three: (await build({ stdin: { contents: "export * from 'three'", resolveDir: '.', loader: 'js' }, bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })).outputFiles[0].text,
  'three/addons': (await lib(ADDONS.map(m => `export * from './node_modules/three/examples/jsm/${m}.js'`).join('\n'))).outputFiles[0].text
}
const appCssText = (await transform(readFileSync('app/app.css', 'utf8'), { loader: 'css', minify: true })).code
// Versioned app URLs (/app.js?v=…) can be cached for a year: a new release changes the version.
const appVersion = createHash('sha256').update(appBundle.outputFiles[0].text).update(appCssText).update(engineBundle.outputFiles[0].text).update(pdfBundle.outputFiles[0].text).update(codeBundle.outputFiles[0].text).digest('hex').slice(0, 12)
const dlWorker = await build({ entryPoints: ['app/dl-worker.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022' })
const release = process.env.RELEASE_SHA || 'development'
const swJs =
  `const VERSION=${JSON.stringify(release)};\n` +
  (await build({ entryPoints: ['app/sw.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022' })).outputFiles[0].text
const offlineManifest = readFileSync('app/offline-manifest.json', 'utf8')
const font = readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'base64')
const css = readFileSync('style.css', 'utf8').replace('INTER_FONT', font)

const assets = {}
function add(name, mime, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  assets['/investor-assets/' + name] = [mime, Buffer.from(bytes).toString('base64'), hash]
}
for (const name of ['page', 'motion', 'space', 'navigation']) {
  const result = await build({
    entryPoints: ['story/' + name + '.js'],
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    external: ['/investor-assets/*']
  })
  add(name + '.js', 'text/javascript', result.outputFiles[0].contents)
}
const orb = readFileSync('story/orb.svg')
add('favicon.svg', 'image/svg+xml', orb)
add('favicon.png', 'image/png', await sharp(orb).resize(32, 32).png().toBuffer())
add('apple-touch-icon.png', 'image/png', await sharp(orb).resize(180, 180).png().toBuffer())
add('icon-192.png', 'image/png', await sharp(orb).resize(192, 192).png().toBuffer())
add('icon-512.png', 'image/png', await sharp(orb).resize(512, 512).png().toBuffer())
add('release.txt', 'text/plain', release)
add('page.css', 'text/css', readFileSync('story/page.css'))
add('inter.woff2', 'font/woff2', Buffer.from(font, 'base64'))
add(
  'mono.woff2',
  'font/woff2',
  readFileSync('node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2')
)
// Headings: Instrument Serif (21 KB a style, preloaded). Handwritten notes: Caveat, fetched only when shown.
const fonts = 'node_modules/@fontsource/'
add('display.woff2', 'font/woff2', readFileSync(fonts + 'instrument-serif/files/instrument-serif-latin-400-normal.woff2'))
add('display-italic.woff2', 'font/woff2', readFileSync(fonts + 'instrument-serif/files/instrument-serif-latin-400-italic.woff2'))
add('hand.woff2', 'font/woff2', readFileSync(fonts + 'caveat/files/caveat-latin-500-normal.woff2'))
for (const family of [
  '@fontsource-variable/inter',
  '@fontsource-variable/jetbrains-mono',
  '@fontsource/instrument-serif',
  '@fontsource/caveat'
]) {
  add(family.split('/')[1] + '.txt', 'text/plain', readFileSync('node_modules/' + family + '/LICENSE'))
}
for (const name of ['world', 'studio']) add(name + '.webp', 'image/webp', readFileSync('story/' + name + '.webp'))
add(
  'preview.jpg',
  'image/jpeg',
  await sharp('story/world.webp').resize(1200, 630).jpeg({ quality: 90 }).toBuffer()
)
const grain = Buffer.alloc(128 * 128 * 4, 255)
let seed = 17
for (let i = 3; i < grain.length; i += 4) {
  seed = (seed * 16807) % 2147483647
  grain[i] = seed % 30
}
add(
  'grain.png',
  'image/png',
  await sharp(grain, { raw: { width: 128, height: 128, channels: 4 } })
    .png()
    .toBuffer()
)
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/worker.mjs',
  readFileSync('desktop-data.mjs', 'utf8').replaceAll('export const ', 'const ') +
    '\n' +
    readFileSync('legal.mjs', 'utf8').replaceAll('export const ', 'const ') +
    '\n' +
    'const securityText=' +
    JSON.stringify(readFileSync('security.txt', 'utf8')) +
    ';\n' +
    readFileSync('routes.mjs', 'utf8') +
    '\n' +
    'const story=' +
    // Asset links in the landing page carry their content hash, so the browser keeps them for a year.
    JSON.stringify(html.replace(/\/investor-assets\/([\w.-]+)/g, (link, name) =>
      assets[link] && !name.endsWith('.txt') ? `${link}?v=${assets[link][2]}` : link)) +
    ', assets=' +
    JSON.stringify(assets) +
    ', css=' +
    JSON.stringify(css) +
    ',client=' +
    JSON.stringify(client.outputFiles[0].text) +
    ',appJs=' +
    JSON.stringify(appBundle.outputFiles[0].text) +
    ',appCss=' +
    JSON.stringify(appCssText) +
    ',engineJs=' +
    JSON.stringify(engineBundle.outputFiles[0].text) +
    ',pdfJs=' +
    JSON.stringify(pdfBundle.outputFiles[0].text) +
    ',codeJs=' +
    JSON.stringify(codeBundle.outputFiles[0].text) +
    ',libJs=' +
    JSON.stringify(libs) +
    ',appVersion=' +
    JSON.stringify(appVersion) +
    ',skinCss=' +
    JSON.stringify(readFileSync('app/skin.css', 'utf8')) +
    ',dlJs=' +
    JSON.stringify(dlWorker.outputFiles[0].text) +
    ',swJs=' +
    JSON.stringify(swJs) +
    ',offlineManifest=' +
    JSON.stringify(offlineManifest) +
    ',appHtml=' +
    appHtml.toString() +
    ';\n' +
    readFileSync('worker.mjs', 'utf8')
)
