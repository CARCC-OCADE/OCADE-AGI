import { readFileSync } from 'node:fs'
import { COMPANY, HELLO_EMAIL, LINKEDIN_COMPANY } from '../config.mjs'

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
  ['/disclaimer', 'Disclaimer']
]

export const siteFooter = () =>
  `<footer class="site-footer"><nav aria-label="Legal">${legalLinks.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
<p><span>© ${COMPANY}</span><a href="mailto:${HELLO_EMAIL}">${HELLO_EMAIL}</a><a href="${LINKEDIN_COMPANY}" target="_blank" rel="noopener">LinkedIn</a></p></footer>`
