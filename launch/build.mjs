import { ADDONS } from './app/madee-core.js'
import sharp from 'sharp'
import { html, sectionIds } from './story/page.mjs'
import { legalPages } from './story/legal-pages.mjs'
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
// The app: app.js holds the chat; every studio is a part of its own, fetched when it is first wanted. A part's name has
// its hash, so it can be cached for a year. Parts find the release through the script tag, not their own address.
const appBundle = await build({
  entryPoints: ['app/app.js'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  splitting: true,
  metafile: true,
  outdir: 'out',
  chunkNames: 'app-lib/[name]-[hash]',
  define: { 'import.meta.url': 'document.scripts.appjs.src' }
})
const appJsText = appBundle.outputFiles.find(f => /[\\/]out[\\/]app\.js$/.test(f.path)).text
const appParts = Object.fromEntries(appBundle.outputFiles.filter(f => f.text !== appJsText).map(f => ['/app-lib/' + f.path.split(/[\\/]/).pop(), f.text]))
const parts = appBundle.metafile.outputs
const firstParts = parts['out/app.js'].imports.filter(i => i.kind === 'import-statement').map(i => i.path.replace(/^out/, ''))
const hindiFile = Object.keys(parts).find(k => parts[k].entryPoint === 'app/lang/hi.js').replace(/^out/, '')
const engineBundle = await build({ entryPoints: ['app/engine.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
// PDF tools (pdf-lib) load only when the Business studio opens.
const pdfBundle = await build({ entryPoints: ['app/pdf-tools.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
// MADEE's editor (CodeMirror) loads only when MADEE opens; three.js only when a MADEE project imports it. The
// preview sandbox has no network, so these libraries are handed to it as text and mapped with an import map.
const codeBundle = await build({ entryPoints: ['app/code-editor.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
// The maker (app/make): fetched the first time a picture or video is made. stage.js runs inside the closed frame, as text.
const stageJs = (await build({ entryPoints: ['app/make/stage.js'], bundle: true, minify: true, write: false, format: 'iife', platform: 'browser', target: 'es2022' })).outputFiles[0].text
const makeBundle = await build({ entryPoints: ['app/make/make.js'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', define: { STAGE_JS: JSON.stringify(stageJs) }, legalComments: 'eof' })
const lib = contents => build({ stdin: { contents, resolveDir: '.', loader: 'js' }, bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', external: ['three'] })
const libs = {
  three: (await build({ stdin: { contents: "export * from 'three'", resolveDir: '.', loader: 'js' }, bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })).outputFiles[0].text,
  'three/addons': (await lib(ADDONS.map(m => `export * from './node_modules/three/examples/jsm/${m}.js'`).join('\n'))).outputFiles[0].text
}
const appCssSource = readFileSync('app/app.css', 'utf8')
const appCssText = (await transform(appCssSource, { loader: 'css', minify: true })).code
// The first paint: the colours and sizes at the top of app.css, the frame's own styles and the script that goes with it.
const appBoot = {
  css: (await transform(appCssSource.slice(0, appCssSource.indexOf('\n* {')) + readFileSync('app/boot.css', 'utf8'), { loader: 'css', minify: true })).code.trim(),
  js: (await transform(readFileSync('app/boot.js', 'utf8').replace('HINDI_FILE', hindiFile), { minify: true, target: 'es2022' })).code.trim(),
  parts: firstParts
}
appBoot.hash = 'sha256-' + createHash('sha256').update(appBoot.js).digest('base64')
// Versioned app URLs (/app.js?v=…) can be cached for a year: a new release changes the version.
const appVersion = createHash('sha256').update(appJsText).update(JSON.stringify(appBoot)).update(Object.keys(appParts).join()).update(appCssText).update(engineBundle.outputFiles[0].text).update(pdfBundle.outputFiles[0].text).update(codeBundle.outputFiles[0].text).update(makeBundle.outputFiles[0].text).digest('hex').slice(0, 12)
const dlWorker = await build({ entryPoints: ['app/dl-worker.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022' })
const release = process.env.RELEASE_SHA || 'development'
const swJs =
  `const VERSION=${JSON.stringify(release)};const PARTS=${JSON.stringify(Object.keys(appParts))};\n` +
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
    loader: { '.svg': 'text' },
    external: ['/investor-assets/*']
  })
  add(name + '.js', 'text/javascript', result.outputFiles[0].contents)
}
// Icons: the OCADE mark in white on the site's near-black, on a rounded square (full bleed for touch icons,
// which the platform masks itself).
const markSvg = readFileSync('brand/mark.svg', 'utf8')
const [, vx, vy, vw, vh] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(markSvg).map(Number)
const markPath = /<path [^>]*d="([^"]+)"/.exec(markSvg)[1]
const icon = (radius, pad) => {
  const side = Math.max(vw, vh) * (1 + 2 * pad)
  const ox = vx - (side - vw) / 2, oy = vy - (side - vh) / 2
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ox} ${oy} ${side} ${side}"><rect x="${ox}" y="${oy}" width="${side}" height="${side}" rx="${side * radius}" fill="#070b0a"/><path fill="#ffffff" fill-rule="evenodd" d="${markPath}"/></svg>`)
}
const tabIcon = icon(0.22, 0.1), touchIcon = icon(0, 0.18)
const png = (svg, size) => sharp(svg, { density: 300 }).resize(size, size).png().toBuffer()
const favicon32 = await png(tabIcon, 32)
add('favicon.svg', 'image/svg+xml', tabIcon)
add('favicon.png', 'image/png', favicon32)
// favicon.ico: one 32 px PNG image inside an ICO container.
const ico = Buffer.alloc(22)
ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico.writeUInt8(32, 6); ico.writeUInt8(32, 7)
ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(favicon32.length, 14); ico.writeUInt32LE(22, 18)
add('favicon.ico', 'image/x-icon', Buffer.concat([ico, favicon32]))
add('apple-touch-icon.png', 'image/png', await png(touchIcon, 180))
add('icon-192.png', 'image/png', await png(touchIcon, 192))
add('icon-512.png', 'image/png', await png(touchIcon, 512))
add('release.txt', 'text/plain', release)
add('inter.woff2', 'font/woff2', Buffer.from(font, 'base64'))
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
// Artwork: AVIF and WebP, full size and a 960 px variant for phones and small windows.
for (const name of ['world', 'studio']) {
  add(name + '.webp', 'image/webp', readFileSync('story/' + name + '.webp'))
  add(name + '-960.webp', 'image/webp', await sharp('story/' + name + '.webp').resize(960).webp({ quality: 72 }).toBuffer())
  add(name + '.avif', 'image/avif', await sharp('story/' + name + '.webp').avif({ quality: 50, effort: 6 }).toBuffer())
  add(name + '-960.avif', 'image/avif', await sharp('story/' + name + '.webp').resize(960).avif({ quality: 50, effort: 6 }).toBuffer())
}
// Social preview: the current hero artwork with the headline, so shared links match the page.
const previewText = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="f" x1="0" x2="1"><stop offset="0" stop-color="#060807" stop-opacity=".96"/><stop offset=".55" stop-color="#060807" stop-opacity=".55"/><stop offset="1" stop-color="#060807" stop-opacity="0"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#f)"/>
<g transform="translate(64 64) scale(0.05)" fill="#fff"><path fill-rule="evenodd" transform="translate(${-vx} ${-vy})" d="${markPath}"/></g>
<text x="128" y="100" font-family="sans-serif" font-size="26" letter-spacing="5" fill="#f4fffb">OCADE / CARCC</text>
<text x="64" y="330" font-family="serif" font-size="64" fill="#fbfafe">We are not creating</text>
<text x="64" y="408" font-family="serif" font-size="64" fill="#fbfafe">an invention.</text>
<text x="64" y="500" font-family="serif" font-style="italic" font-size="64" fill="#aefde0">We are creating an inventor.</text>
</svg>`)
add(
  'preview.jpg',
  'image/jpeg',
  await sharp('story/world.webp').resize(1200, 630, { fit: 'cover', position: 'right' }).composite([{ input: previewText }]).jpeg({ quality: 85 }).toBuffer()
)
const v = name => `/investor-assets/${name}?v=${assets['/investor-assets/' + name][2]}`
// The stylesheet is inlined (one request fewer before first paint); its font and image links carry hashes.
const pageCss = (await transform(readFileSync('story/page.css', 'utf8'), { loader: 'css', minify: true })).code
  .replace(/url\(([\w.-]+)\)/g, (m, name) => (assets['/investor-assets/' + name] ? `url(${v(name)})` : m))
  .replace(/url\(world\.webp\)/g, `url(${v('world.webp')})`)
const heroCss = `.art,.orb{background-image:image-set(url(${v('world-960.avif')}) type("image/avif"),url(${v('world-960.webp')}) type("image/webp"))}` +
  `@media (min-width:961px){.art,.orb{background-image:image-set(url(${v('world.avif')}) type("image/avif"),url(${v('world.webp')}) type("image/webp"))}}` +
  `.room.near:not(.live){background-image:image-set(url(${v('studio-960.avif')}) type("image/avif"),url(${v('studio-960.webp')}) type("image/webp"))}` +
  `@media (min-width:961px){.room.near:not(.live){background-image:image-set(url(${v('studio.avif')}) type("image/avif"),url(${v('studio.webp')}) type("image/webp"))}}`
const heroPreload =
  `<link rel="preload" as="image" type="image/avif" media="(max-width: 960px)" href="${v('world-960.avif')}" fetchpriority="high">` +
  `<link rel="preload" as="image" type="image/avif" media="(min-width: 961px)" href="${v('world.avif')}" fetchpriority="high">`
const landing = html.replace('HERO_PRELOAD', heroPreload).replace('CRITICAL_CSS', `<style>${pageCss}${heroCss}</style>`)
for (const id of ['origin', 'roadmap', 'team', 'invest']) if (!sectionIds.includes(id)) throw new Error('missing section #' + id)
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/worker.mjs',
  readFileSync('desktop-data.mjs', 'utf8').replaceAll('export const ', 'const ') +
    '\n' +
    'const securityText=' +
    JSON.stringify(readFileSync('security.txt', 'utf8')) +
    ';\n' +
    readFileSync('site-api.mjs', 'utf8').replace(/^export /gm, '') +
    '\nconst toolkit = (() => {\n' + readFileSync('mcp.mjs', 'utf8').replace(/^export /gm, '') + '\nreturn toolkit })()\n' +
    '\n' +
    readFileSync('routes.mjs', 'utf8') +
    '\n' +
    'const story=' +
    // Asset links in the landing page carry their content hash, so the browser keeps them for a year.
    JSON.stringify(landing.replace(/\/investor-assets\/([\w.-]+)(?![\w.-]|\?v=)/g, (link, name) =>
      assets[link] && !name.endsWith('.txt') ? `${link}?v=${assets[link][2]}` : link)) +
    ', legalPages=' +
    JSON.stringify(Object.fromEntries(Object.entries(legalPages).map(([path, page]) => [path, page.replace(/\/investor-assets\/([\w.-]+)(?![\w.-]|\?v=)/g, (link, name) =>
      assets[link] && !name.endsWith('.txt') ? `${link}?v=${assets[link][2]}` : link)]))) +
    ', assets=' +
    JSON.stringify(assets) +
    ', css=' +
    JSON.stringify(css) +
    ',client=' +
    JSON.stringify(client.outputFiles[0].text) +
    ',appJs=' +
    JSON.stringify(appJsText) +
    ',appParts=' +
    JSON.stringify(appParts) +
    ',appBoot=' +
    JSON.stringify(appBoot) +
    ',appCss=' +
    JSON.stringify(appCssText) +
    ',engineJs=' +
    JSON.stringify(engineBundle.outputFiles[0].text) +
    ',pdfJs=' +
    JSON.stringify(pdfBundle.outputFiles[0].text) +
    ',codeJs=' +
    JSON.stringify(codeBundle.outputFiles[0].text) +
    ',makeJs=' +
    JSON.stringify(makeBundle.outputFiles[0].text) +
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
