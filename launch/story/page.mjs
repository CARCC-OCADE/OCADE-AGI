const challenges = [
  ['Job displacement and insufficient new employment.', 'Create employment through new industries.'],
  ['Underused human intelligence and independent thinking.', 'Strengthen independent thinking and skills.'],
  ['Barriers to independent discoveries and inventions.', 'Pursue original, verifiable discoveries.'],
  ['Foreign technology and foreign-currency dependence.', 'Develop indigenous intellectual property.'],
  ['Import reliance and merchandise trade imbalance.', 'Build exportable technologies in India.'],
  ['Gaps in advanced manufacturing capacity.', 'Translate inventions into industrial products.'],
  ['Unequal access to capital, tools and expertise.', 'Make advanced tools more accessible.'],
  ['AI errors, incomplete work and high costs.', 'Deliver reliable, affordable execution.']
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
  'Scientific and engineering talent',
  'Computing equipment',
  'Research and experiments',
  'Training and inference compute',
  'Workspace and infrastructure',
  'Security and safety',
  'Operations and commercialization',
  'Contingency reserve'
]
const phases = [
  ['Months 1–3', 'Foundation'],
  ['Months 4–6', 'Build and test'],
  ['Month 6', 'First release'],
  ['Months 7–12', 'Earn and evolve'],
  ['Years 2–3', 'ASI and AGSI research']
]
const principles = [
  ['Protect', 'Secure research environments, restrict access and maintain audit trails.'],
  ['Test', 'Give independent reviewers the authority to stop work if safety tests fail.'],
  ['Release', 'Require human approval for consequential actions and independent review before release.']
]
const address = 'caeracadane28@gmail.com'
const body = [
  'Name',
  'Organisation',
  'Where I heard about OCADE',
  'Proposed investment amount',
  'Questions',
  'Preferred meeting time'
]
  .map(x => x + ': ')
  .join('\r\n')
const mail = 'mailto:' + address + '?subject=OCADE%20investment%20interest&amp;body=' + encodeURIComponent(body)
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
    <div class="art" role="img" aria-label="A man's hand cradling a luminous crimson planet above a violet horizon.">
      <div class="etch">HAANS</div>
      <div class="glyphs" aria-hidden="true">${['∑', '{ }', 'λ', 'π', '0x', '∫', '∞', '≔', '∂', '&lt;/&gt;', 'φ', 'Δ'].map(x => `<i>${x}</i>`).join('')}</div>
    </div>
    <div class="intro">
      <p class="label">Investor discussion <span>·</span> Pre-seed</p>
      <h1>We are not <br>creating an <br>invention. <br><em>We are creating <br>an inventor.</em></h1>
      <p class="sub">OCADE by CARCC. Built in India.<br> Built for humanity. Built for the world.</p>
      <p class="scribble" aria-hidden="true"><span>it learns, it tests, it invents</span><svg viewBox="0 0 320 24" preserveAspectRatio="none"><path pathLength="1" d="M4 16c40-9 84-12 128-8s84 9 124 4 40-8 60-6"/></svg></p>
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
    'objectives',
    'Intelligence roadmap',
    `<h2>Three horizons.</h2>
    <p class="notice">Research objectives, not achievements. No system has reached any of them, and there is no agreed definition of when one would.</p>
    <ol class="worlds">${worlds.map(([abbr, name, description, test]) => `<li><div class="orb" aria-hidden="true"></div><h3>${abbr}</h3><strong>${name}</strong><p>${description}</p><p class="test">${test}</p></li>`).join('')}</ol>`
  ],
  [
    'today',
    'What we have today',
    `<div class="split"><div><h2>OCADE Pre-AGI</h2><p class="label">In development</p><p>A personal AI agent across the command line, desktop app, web and messaging gateway.</p>
    <p>Developers are our first focus. We want OCADE to understand an unfamiliar codebase, trace a bug and propose a fix that can be checked.</p>
    <p class="note">Computer control is in development. You decide which actions the agent can take on your computer.</p></div>
    <div class="glass product"><p class="label">Proposed path to customers</p>
    <dl><dt>Developer pilots</dt><dd>Test recurring debugging and maintenance tasks with engineering teams.</dd>
    <dt>Individual access</dt><dd>Offer a free usage allowance, subscriptions and metered use.</dd>
    <dt>Industry and research</dt><dd>Explore business licences, controlled scientific partnerships and manufacturing pilots after validation.</dd></dl></div></div>`
  ],
  [
    'roadmap',
    'Capital priorities',
    `<h2>What the round funds.</h2>
    <ol class="tiles">${capital.map((x, i) => `<li class="glass"><span>${num(i)}</span>${x}</li>`).join('')}</ol>
    <h3 class="label">Proposed timeline</h3><ol class="timeline">${phases.map(([time, step]) => `<li><strong>${time}</strong>${step}</li>`).join('')}</ol>
    <p class="note">The first commercial release depends on safety and capability review. Later milestones are research goals.</p>`
  ],
  [
    'round',
    'The investment',
    `<h2><span class="amount">₹200 crore,</span> <span class="round-detail">one coordinated round, negotiable equity, for research and development.</span></h2>
    <div class="safety">${principles.map(([title, line]) => `<article><h3>${title}</h3><p>${line}</p></article>`).join('')}</div>
    <div class="team glass"><div><span class="label">Bengaluru, India</span><strong>Haans Antoni</strong>Founder &amp; CEO</div><p>We plan to build a team of 40–50 people in Bengaluru. The Chief Scientist and CTO roles are open, with specialists in research, engineering, safety and commercialization to follow.</p></div>`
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
    `<div class="glass letter"><h2>Interested in investing?</h2>
    <p>Email us at <a id="address" href="${mail}">${address}</a>. Tell us where you heard about OCADE, the amount you would like to invest, and any questions. Ask for more details anytime, and let's take the conversation further in a meeting.</p>
    <div class="actions"><a class="pill bright" id="email" href="${mail}">Email us ${arrow}</a><button class="pill" id="copy">Copy email <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" stroke="currentColor" fill="none" stroke-width="1.5"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M4 13H3V3h10v1"/></svg></button></div>
    <output role="status"></output></div>`
  ],
  [
    'continue',
    'OCADE',
    `<footer><button id="continue-btn" class="pill bright">Continue with OCADE ${arrow}</button>
    <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav><small>© CARCC</small></footer>`
  ]
]
const title = 'OCADE'
const description = 'OCADE by CARCC: research toward AGI, ASI and AGSI.'
export const html = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="https://ocade.in/">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:url" content="https://ocade.in/"><meta property="og:image" content="https://ocade.in/investor-assets/preview.jpg">
<meta property="og:image:alt" content="A crimson world above a strong outstretched hand"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#060807">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="preload" as="image" href="/investor-assets/world.webp" fetchpriority="high">
<link rel="preload" as="font" href="/investor-assets/display.woff2" type="font/woff2" crossorigin>
<link rel="preload" as="font" href="/investor-assets/display-italic.woff2" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/investor-assets/page.css"><script type="module" src="/investor-assets/page.js"></script>
<noscript><style>.room{background-image:url(/investor-assets/studio.webp)}</style></noscript></head>
<body><a class="skip" href="#invest">Skip to investment contact</a><div class="sky" aria-hidden="true"></div>
<header><a href="#origin" class="name">OCADE <span>/</span> CARCC</a>
<nav aria-label="Chapters"><a href="#research">Research</a><a href="#roadmap">Roadmap</a><a href="#round">Team</a></nav>
<a class="pill" href="#invest">Invest ${arrow}</a></header>
<main>${scenes.map(([id, title, content], i) => `<section id="${id}" aria-label="${title}" tabindex="-1"><div class="frame"><div class="inner">${i && i !== 10 ? `<p class="label chapter">${num(i)} / ${title}</p>` : ''}${content}</div></div></section>`).join('')}</main>
<div class="cue">Scroll down to continue to OCADE<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="m3 6 6 6 6-6" stroke="currentColor" stroke-width="1.7"/></svg></div>
<div class="meter" aria-hidden="true"><span>01</span><b></b>11</div>
<dialog class="glass" aria-labelledby="status"><p id="status">OCADE is being updated. We'll be live soon.</p><button class="pill">Close</button></dialog>
</body></html>`
