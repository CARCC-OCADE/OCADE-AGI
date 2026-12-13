// Stage a Webapp build as the hosted static site: files under site/home/desktop/, and an
// index.html that tells the app it is the Webapp at that base path.
import { cpSync, copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const [build] = process.argv.slice(2)
const site = join(here, 'site')
const root = join(site, 'home/desktop')
const BOOTSTRAP =
  '<script>window.__OCADE_UI_SURFACE__="webapp";window.__OCADE_AUTH_REQUIRED__=true;window.__OCADE_BASE_PATH__="/home/desktop";</script>'

if (!build) throw new Error('usage: node stage.mjs <webapp build dir>')
rmSync(site, { force: true, recursive: true })
cpSync(build, root, { recursive: true })
const index = join(root, 'index.html')
const html = readFileSync(index, 'utf8')
if (html.split('<head>').length !== 2) throw new Error('index.html must have exactly one <head>')
writeFileSync(index, html.replace('<head>', `<head>${BOOTSTRAP}`))
copyFileSync(join(here, '_headers'), join(site, '_headers'))
console.log(`staged ${build} at ${root}`)
