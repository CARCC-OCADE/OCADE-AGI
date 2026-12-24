import { INVEST_EMAIL, INVEST_MAILTO, LANDING_ONLY } from '../config.mjs'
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
const example = ['Read the notes', 'Sorted method, results and open questions', 'Wrote the report and checked its numbers']
const milestones = [
  ['Foundation', 'Core team, research environment and evaluation suite.'],
  ['Build and test', 'Developer pilots on real debugging and maintenance work.'],
  ['First public release', 'OCADE opens to everyone after safety and capability review.'],
  ['ASI and AGSI research', 'Longer-term research toward systems that can invent.']
]
const principles = [
  ['Protect', 'Secure research environments, restrict access and maintain audit trails.'],
  ['Test', 'Give independent reviewers the authority to stop work if safety tests fail.'],
  ['Release', 'Require human approval for consequential actions and independent review before release.']
]
const num = i => String(i + 1).padStart(2, '0')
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
      <p class="label">AGI research <span>·</span> Early preview</p>
      <h1>We are not creating an invention. <em data-text="We are creating an inventor.">We are creating an inventor.</em></h1>
      <p class="sub">Ask a question, hand over a file or set a task: OCADE is a personal agent that works on it with you. An early research preview.</p>
      ${LANDING_ONLY ? '' : '<p class="hero-link"><a class="pill bright" href="/app">Try OCADE Preview</a><button class="pill" id="install" type="button">Install app</button></p>'}
      <form class="waitlist" id="waitlist" novalidate>
        <label for="waitlist-email">Join the waitlist for research updates and early access.</label>
        <div class="row"><input id="waitlist-email" type="email" name="email" autocomplete="email" placeholder="you@example.com" required maxlength="254">
        <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
        <button class="pill" type="submit">Join the waitlist</button></div>
        <p class="status" role="status" aria-live="polite"></p><p class="count" hidden></p>
      </form>
    </div>
`
  ],
  // The word is drawn in characters by signal.js; this copy shows where the 3D world does not run.
  ['signal', 'OCADE', `<p class="signal" aria-hidden="true">OCADE</p>`],
  [
    'today',
    'What it does today',
    `<div class="split"><div><h2>OCADE Preview</h2><p>An early agent across the command line, desktop app, web and messaging gateway. It is a research preview, not a finished product.</p>
    <p>Developers are our first focus. We want OCADE to understand an unfamiliar codebase, trace a bug and propose a fix that can be checked.</p>
    <p class="note">Computer control is in development. You decide which actions the agent can take on your computer.</p></div>
    <div class="glass product"><h3 class="label">Example task <span>·</span> Illustration</h3>
    <div class="ask"><p>Turn my lab notes into a one-page report.</p><span class="file">lab-notes.pdf</span></div>
    <ol class="steps">${example.map(step => `<li>${step}</li>`).join('')}</ol>
    <div class="done"><strong>lab-report.docx</strong><p>One page, ready for you to check.</p></div></div></div>`
  ],
  ['problem', 'The problem', `<h2>Eight challenges.</h2>${cards(0)}<p class="note">These are the problems that led us to this research, in India and beyond.</p>`],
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
    'milestones',
    'Near-term milestones',
    `<h2>What comes next.</h2>
    <div class="timeline"><i class="path" aria-hidden="true"></i><ol>${milestones.map(([step, line], i) => `<li><strong>${num(i)} · ${step}</strong>${line}</li>`).join('')}</ol></div>
    <p class="note">The first public release depends on safety and capability review. Later milestones are research goals.</p>`
  ],
  [
    'safety',
    'Safety',
    `<div class="guard"><h2>Safety decides the pace.</h2>
    <p>Three rules for every stage of the research.</p>
    <ol class="gates">${principles.map(([title, line], i) => `<li><span>${num(i)}</span><h3>${title}</h3><p>${line}</p></li>`).join('')}</ol></div>
    <div class="core" aria-hidden="true"><i></i><i></i><i></i></div>`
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
    'studio',
    'Bengaluru',
    `<div class="room" role="img" aria-label="A programmer wearing an OCADE shirt works at night beneath the stars."><div class="monitor" aria-hidden="true"><pre></pre></div><div class="steam" aria-hidden="true"></div></div>
    <blockquote>“Intelligence should not make humanity irrelevant. It should make humanity more capable than ever before.”</blockquote>`
  ],
  [
    'invest',
    'Invest',
    `<div class="glass letter"><h2>Invest in OCADE</h2>
    <p>To invest, to pitch an idea or to ask us something, write to us.</p>
    <div class="actions"><a class="pill bright" id="email" href="${INVEST_MAILTO.replaceAll('&', '&amp;')}">Email us</a></div>
    <p class="alt"><span id="address">${INVEST_EMAIL}</span><button class="link" id="copy" type="button">Copy email</button></p>
    <output role="status" aria-live="polite"></output></div>`
  ],
  [
    'continue',
    'OCADE',
    `<div class="end"><div class="orb home" aria-hidden="true"></div><h2>Build what comes next.</h2><p>Built in India. Built for humanity. Built for the world.</p>${LANDING_ONLY ? '' : '<a href="/app" class="pill bright">Try OCADE Preview</a>'}${siteFooter()}</div>`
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
<link rel="apple-touch-icon" href="/apple-touch-icon.png">${LANDING_ONLY ? '' : '<link rel="manifest" href="/manifest.webmanifest">'}
HERO_PRELOAD
<link rel="preload" as="font" href="/investor-assets/display.woff2" type="font/woff2" crossorigin>
<link rel="preload" as="font" href="/investor-assets/inter.woff2" type="font/woff2" crossorigin>
CRITICAL_CSS<noscript><style>#install{display:none}.room{background-image:url(/investor-assets/studio.webp)}</style></noscript>
<script type="module" src="/investor-assets/page.js"></script></head>
<body><a class="skip" href="#main">Skip to content</a><div class="sky" aria-hidden="true"></div>
<header><a href="#origin" class="name">${mark(26)}OCADE <span class="by"><span>/</span> CARCC</span></a>
<nav aria-label="Sections"><a href="#research">Research</a><a href="#roadmap">Roadmap</a><a href="#today">Product</a><a href="#team">Team</a>${LANDING_ONLY ? '' : '<a href="/docs/">Docs</a>'}</nav>
<div class="actions-top">${LANDING_ONLY ? '' : '<a class="pill bright go" href="/app">Try OCADE</a>'}<a class="pill" href="#invest">Invest</a></div></header>
<main id="main">${scenes.map(([id, title, content], i) => `<section id="${id}" aria-label="${title}" tabindex="-1"><div class="frame"><div class="inner">${i > 1 && i !== scenes.length - 1 ? `<p class="label chapter">${num(i - 2)} / ${title}</p>` : ''}${content}</div></div></section>`).join('')}</main>
<div class="cue" aria-hidden="true">Scroll down to continue<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="m3 6 6 6 6-6" stroke="currentColor" stroke-width="1.7"/></svg></div>
<dialog class="glass" aria-labelledby="status"><p id="status">OCADE is being updated. We'll be live soon.</p><button class="pill">Close</button></dialog>
</body></html>`
