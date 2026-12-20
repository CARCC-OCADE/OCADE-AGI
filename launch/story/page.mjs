import { INVEST_EMAIL, CAREERS_EMAIL, GMAIL_COMPOSE, MAILTO, DECK_COMPOSE, careersCompose } from '../config.mjs'
import { mark, siteFooter } from './footer.mjs'
const challenges = [
  ['Job displacement and insufficient new employment.', 'Create employment through new industries.'],
  ['Underused human intelligence and independent thinking.', 'Strengthen independent thinking and skills.'],
  ['Barriers to independent discoveries and inventions.', 'Pursue original, verifiable discoveries.'],
  ['Foreign technology and foreign-currency dependence.', 'Develop indigenous intellectual property.'],
  ['Import reliance and merchandise trade imbalance.', 'Build exportable technologies in India.'],
  ['Gaps in advanced manufacturing capacity.', 'Translate inventions into industrial products.'],
  ['Unequal access to capital, tools and expertise.', 'Make advanced tools more accessible.'],
  ['Unreliable machine output, incomplete work and high costs.', 'Deliver reliable, affordable execution.']
]
const loop = [
  ['Understand', 'Define the goal, context and constraints.'],
  ['Explore', 'Consider new approaches and hypotheses.'],
  ['Test', 'Run experiments, correct errors and complete the work.'],
  ['Verify', 'Check the evidence and reproduce the result.'],
  ['Learn', 'Retain improvements that pass verification.']
]
const worlds = [
  [
    'AGI',
    'Artificial General Intelligence',
    'Learns and reasons across most tasks at the level of a skilled adult.',
    'Test: matches skilled people on tasks it was never trained for.'
  ],
  [
    'ASI',
    'Artificial Superintelligence',
    'Exceeds the best human experts in virtually every field.',
    'Test: outperforms leading specialists across many fields, not one.'
  ],
  [
    'AGSI',
    'Artificial General Superintelligence',
    'Our term: superintelligence that invents. It forms its own questions, runs the experiments and produces discoveries others can verify.',
    'Test: matches years of work by large expert teams, with results that reproduce.'
  ]
]
const capital = [
  ['Talent', 'Researchers, engineers and safety specialists in Bengaluru.'],
  ['Compute', 'Training, evaluation and inference capacity.'],
  ['Research', 'Experiments, benchmarks and independent review.'],
  ['Safety', 'Secure environments, audits and release controls.'],
  ['Operations', 'Infrastructure, legal and first customer pilots.']
]
const milestones = [
  ['Foundation', 'Core team, research environment and evaluation suite.'],
  ['Build and test', 'Developer pilots on real debugging and maintenance work.'],
  ['First public release', 'OCADE opens to everyone after safety and capability review.'],
  ['ASI and AGSI research', 'Longer-term research toward systems that can invent.']
]
const roles = [
  ['Chief Technology Officer', 'Lead the research platform, evaluation and safety engineering from the first line of code.'],
  ['Chief Financial Officer', 'Own fundraising, finance, compliance and the path from research to revenue.']
]
const principles = [
  ['Protect', 'Secure research environments, restrict access and maintain audit trails.'],
  ['Test', 'Give independent reviewers the authority to stop work if safety tests fail.'],
  ['Release', 'Require human approval for consequential actions and independent review before release.']
]
const amp = s => s.replaceAll('&', '&amp;')
const gmail = amp(GMAIL_COMPOSE)
const mail = amp(MAILTO)
const ext = 'target="_blank" rel="noopener"'
const num = i => String(i + 1).padStart(2, '0')
const arrow =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 16 16 4M5 4h11v11"/></svg>'
function cards(side) {
  return (
    '<ol class="cards">' +
    challenges
      .map(
        (pair, i) =>
          `<li class="glass"><span>${num(i)}</span>${pair[side]}${side ? `<div class="front" aria-hidden="true"><span>${num(i)}</span>${pair[0]}</div>` : ''}</li>`
      )
      .join('') +
    '</ol>'
  )
}
const scenes = [
  [
    'origin',
    'OCADE',
    `
    <div class="art" role="img" aria-label="A hand holding a glowing green planet circled by a ring of symbols.">
      <div class="glyphs" aria-hidden="true">${['∑', '{ }', 'λ', 'π', '0x', '∫', '∞', '≔', '∂', '&lt;/&gt;', 'φ', 'Δ'].map(x => `<i>${x}</i>`).join('')}</div>
    </div>
    <div class="intro">
      <p class="label">Research towards AGI <span>·</span> Pre-product research stage</p>
      <h1>We are not creating an invention. <em>We are creating an inventor.</em></h1>
      <p class="sub">OCADE by CARCC. Built in India. Built for humanity. Built for the world.</p>
      <div class="actions hero-actions"><a class="pill bright" href="/app">Try OCADE Preview ${arrow}</a><a class="pill" href="${gmail}" ${ext}>Invest</a></div>
      <form class="waitlist" id="waitlist" novalidate>
        <label for="waitlist-email">Join the waitlist for research updates and early access.</label>
        <div class="row"><input id="waitlist-email" type="email" name="email" autocomplete="email" placeholder="you@example.com" required maxlength="254">
        <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
        <button class="pill bright" type="submit">Join the waitlist</button></div>
        <p class="status" role="status" aria-live="polite"></p><p class="count" hidden></p>
      </form>
    </div>
`
  ],
  ['problem', 'The problem', `<h2>Eight challenges.</h2>${cards(0)}`],
  [
    'response',
    'Our response',
    `<h2>Create opportunity.</h2>${cards(1)}<p class="note">These are the outcomes we aim to test as research moves into products and industry.</p>`
  ],
  [
    'research',
    'The solution loop',
    `<div class="split"><div><h2>How would an inventor learn?</h2>
    <p>Our proposed architecture, OCIA, asks whether a system can learn from a verified result and apply that knowledge to an unfamiliar task.</p>
    <p class="note">Independent researchers would compare performance under matched conditions, recording cost, failures and repeatability.</p></div>
    <ol class="ring">${loop.map(([title, detail], i) => `<li style="--angle:${i * 72}deg"><strong>${title}</strong> <span>${detail}</span></li>`).join('')}</ol></div>`
  ],
  [
    'roadmap',
    'Intelligence roadmap',
    `<h2>Three horizons.</h2>
    <p class="notice">Research objectives, not achievements. No system has reached any of them, and there is no agreed definition of when one would.</p>
    <ol class="worlds">${worlds.map(([abbr, name, description, test]) => `<li><div class="orb" aria-hidden="true"></div><h3>${abbr}</h3><strong>${name}</strong><p>${description}</p><p class="test">${test}</p></li>`).join('')}</ol>`
  ],
  [
    'today',
    'What we have today',
    `<div class="split"><div><h2>OCADE Preview</h2><p class="label">Research preview</p><p>An early agent across the command line, desktop app, web and messaging gateway. It is a research preview, not a finished product.</p>
    <p>Developers are our first focus. We want OCADE to understand an unfamiliar codebase, trace a bug and propose a fix that can be checked.</p>
    <p class="note">Computer control is in development. You decide which actions the agent can take on your computer.</p></div>
    <div class="glass product"><h3 class="label">Proposed path to customers</h3>
    <dl><dt>Developer pilots</dt><dd>Test recurring debugging and maintenance tasks with engineering teams.</dd>
    <dt>Individual access</dt><dd>Offer a free usage allowance and paid plans.</dd>
    <dt>Industry and research</dt><dd>Explore business licences, controlled scientific partnerships and manufacturing pilots after validation.</dd></dl></div></div>`
  ],
  [
    'milestones',
    'Near-term milestones',
    `<h2>What comes next.</h2>
    <ol class="timeline">${milestones.map(([step, line], i) => `<li><strong>${num(i)} · ${step}</strong>${line}</li>`).join('')}</ol>
    <p class="note">The first public release depends on safety and capability review. Later milestones are research goals.</p>`
  ],
  [
    'funds',
    'Capital priorities',
    `<h2>What the round funds.</h2>
    <ol class="tiles">${capital.map(([title, line], i) => `<li class="glass"><span>${num(i)}</span><strong>${title}</strong>${line}</li>`).join('')}</ol>
    <div class="safety">${principles.map(([title, line]) => `<article><h3>${title}</h3><p>${line}</p></article>`).join('')}</div>`
  ],
  [
    'team',
    'Team',
    `<h2>The team.</h2>
    <div class="people">
      <article class="glass person"><div class="photo" role="img" aria-label="Photo of Haans Antoni coming soon">HA</div>
        <div><h3>Haans Antoni</h3><p class="label">Founder &amp; CEO · Bengaluru</p>
        <p>Haans founded CARCC to build OCADE, research towards AGI that can learn, test and invent. He leads research direction and the company.</p></div></article>
    </div>`
  ],
  [
    'careers',
    'Careers',
    `<h2>Build OCADE with us.</h2>
    <p>Two founding roles, in Bengaluru.</p>
    <ul class="roles">${roles.map(([role, line]) => `<li class="glass"><h3>${role}</h3><p>${line}</p><a class="pill" href="${amp(careersCompose(role))}" ${ext}>Apply ${arrow}</a></li>`).join('')}</ul>
    <p class="alt">Or write to <a href="mailto:${CAREERS_EMAIL}">${CAREERS_EMAIL}</a>.</p>`
  ],
  [
    'studio',
    'Bengaluru',
    `<div class="room" role="img" aria-label="A programmer wearing an OCADE shirt works at night beneath the stars."><div class="monitor" aria-hidden="true"><pre></pre></div><div class="steam" aria-hidden="true"></div></div>
    <blockquote>“Intelligence should not make humanity irrelevant. It should make humanity more capable than ever before.”</blockquote>`
  ],
  [
    'invest',
    'Investor enquiries',
    `<div class="glass letter"><h2>Invest in OCADE</h2>
    <p>We're raising our pre-seed round to build the OCADE research team and first release. Contact us for the investor deck and terms.</p>
    <div class="actions"><a class="pill bright" id="email" href="${gmail}" ${ext}>Email us ${arrow}</a><a class="pill" href="${amp(DECK_COMPOSE)}" ${ext}>Request investor deck ${arrow}</a></div>
    <p class="alt"><a href="${mail}">Use another email app</a><span aria-hidden="true">·</span><span id="address">${INVEST_EMAIL}</span><button class="link" id="copy" type="button">Copy email</button></p>
    <output role="status" aria-live="polite"></output></div>`
  ],
  [
    'continue',
    'OCADE',
    `<div class="end"><a href="/app" class="pill bright">Try OCADE Preview ${arrow}</a>${siteFooter()}</div>`
  ]
]
const title = 'OCADE by CARCC – Research towards AGI'
const description = 'OCADE by CARCC: research toward AGI, ASI and AGSI. Built in India.'
export const sectionIds = scenes.map(s => s[0])
export const html = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="https://ocade.in/">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:url" content="https://ocade.in/"><meta property="og:image" content="https://ocade.in/investor-assets/preview.jpg">
<meta property="og:image:alt" content="A hand holding a glowing green planet, with the words: We are creating an inventor."><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#060807">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/site.webmanifest">
HERO_PRELOAD
<link rel="preload" as="font" href="/investor-assets/display.woff2" type="font/woff2" crossorigin>
<link rel="preload" as="font" href="/investor-assets/inter.woff2" type="font/woff2" crossorigin>
CRITICAL_CSS<noscript><style>.room{background-image:url(/investor-assets/studio.webp)}</style></noscript>
<script type="module" src="/investor-assets/page.js"></script></head>
<body><a class="skip" href="#main">Skip to content</a><div class="sky" aria-hidden="true"></div>
<header><a href="#origin" class="name">${mark(26)}OCADE <span>/</span> CARCC</a>
<nav aria-label="Sections"><a href="#research">Research</a><a href="#roadmap">Roadmap</a><a href="#team">Team</a><a href="#careers">Careers</a></nav>
<a class="pill" href="${gmail}" ${ext}>Invest ${arrow}</a></header>
<main id="main">${scenes.map(([id, title, content], i) => `<section id="${id}" aria-label="${title}" tabindex="-1"><div class="frame"><div class="inner">${i && i !== scenes.length - 1 ? `<p class="label chapter">${num(i)} / ${title}</p>` : ''}${content}</div></div></section>`).join('')}</main>
<div class="cue" aria-hidden="true">Scroll down to continue<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="m3 6 6 6 6-6" stroke="currentColor" stroke-width="1.7"/></svg></div>
<dialog class="glass" aria-labelledby="status"><p id="status">OCADE is being updated. We'll be live soon.</p><button class="pill">Close</button></dialog>
</body></html>`
