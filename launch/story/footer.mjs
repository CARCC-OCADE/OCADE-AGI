import { readFileSync } from 'node:fs'
import { COMPANY, HELLO_EMAIL, LANDING_ONLY } from '../config.mjs'

// The OCADE mark (traced from the brand logo), drawn in the current text colour.
export const mark = (size = 28) =>
  readFileSync(new URL('../brand/mark.svg', import.meta.url), 'utf8')
    .trim()
    .replace('<svg ', `<svg class="mark" width="${size}" height="${size}" aria-hidden="true" focusable="false" `)

export const legalLinks = [
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
  ['/cookies', 'Cookies'],
  ['/acceptable-use', 'Acceptable use'],
  ['/disclaimer', 'Disclaimer'],
  ['/what-leaves', 'What leaves your device']
]

const columns = [
  ...(LANDING_ONLY ? [] : [['Product', [['/app', 'OCADE Preview'], ['/docs/', 'Documentation']]]]),
  ['Company', [['/#research', 'Research'], ['/#roadmap', 'Roadmap'], ['/#team', 'Team'], ['/#invest', 'Invest']]],
  ['Legal', legalLinks]
]
const list = links => `<ul>${links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>`

export const siteFooter = () =>
  `<footer class="site-footer"><div class="cols"><div class="brand">${mark(24)}<strong>OCADE</strong><p>Research towards AGI. Built in India by CARCC.</p></div>
${columns.map(([title, links]) => `<nav aria-label="${title}"><h3>${title}</h3>${list(links)}</nav>`).join('')}</div>
<p class="legal"><span>© ${new Date().getFullYear()} ${COMPANY}. All rights reserved.</span><a href="mailto:${HELLO_EMAIL}">${HELLO_EMAIL}</a></p></footer>`
