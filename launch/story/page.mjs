import { COLOUR, INVEST_EMAIL, INVEST_MAILTO } from '../config.mjs'
import { HUES } from './colour.mjs'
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
  ['Test', 'Run experiments and correct errors.'],
  ['Verify', 'Check the evidence and reproduce the result.'],
  ['Learn', 'Retain improvements that pass verification.']
]
// Every figure names its publisher and date and links to it; the drawings show the same numbers and nothing else. Check them again
// before changing one.
const bars = (rows, top) => `<div class="chart bars" aria-hidden="true">${rows.map(([label, value, note]) => `<div><b>${note}</b><i style="--part:${(value / top).toFixed(4)}"></i><span>${label}</span></div>`).join('')}</div>`
const grid = (cols, rows, note) => `<div class="chart grid" aria-hidden="true"><i style="--cols:${cols};--rows:${rows};aspect-ratio:${cols}/${rows}"></i><span>${note}</span></div>`
const market = [
  ['2.7', '$', ' trillion', 'Worldwide spending on AI in 2026, up 49.5% in one year.', 'Gartner forecast, September 2026', 'https://www.gartner.com/en/newsroom/press-releases/2026-09-16-gartner-forecasts-worldwide-ai-spending-to-grow-49-point-5-percent-in-2026',
    bars([['2025', 1.79, '1.8'], ['2026', 2.67, '2.7'], ['2027', 3.64, '3.6']], 3.64)],
  ['3.4', '$', ' trillion', 'Expected world spending on research and development in 2026: the work an inventor would speed up.', 'WIPO, September 2026', 'https://www.wipo.int/pressroom/en/articles/2026/article_0014.html',
    grid(17, 2, 'One square: $100 billion')],
  ['1', '₹', ' lakh crore', 'India’s fund for research, development and innovation: a trillion rupees of long-term finance for deep technology.', 'Government of India, 2025', 'https://pib.gov.in/PressReleasePage.aspx?PRID=2186327',
    grid(20, 5, 'One square: ₹1,000 crore')],
  ['38,000', '', ' GPUs', 'Computing power opened to researchers and start-ups by the IndiaAI Mission, whose first goal was 10,000.', 'Government of India, December 2025', 'https://pib.gov.in/PressReleasePage.aspx?PRID=2209737',
    bars([['First goal', 10, '10,000'], ['Opened', 38, '38,000']], 38)]
]
// Each stands on the line at its true year; the words are spread out below so that they can be read.
const events = [
  [1950, 'Alan Turing asks: can machines think?'],
  [1997, 'Deep Blue beats the world chess champion.'],
  [2012, 'AlexNet: neural networks learn to see.'],
  [2017, 'The transformer, the design behind today’s AI.'],
  [2020, 'AlphaFold 2 predicts the shapes of proteins.'],
  [2022, 'ChatGPT brings AI to everyone.'],
  [2024, 'A Nobel Prize for science done with AI.'],
  [0, 'A machine that invents. Nobody is there yet. This is our question.']
]
const spot = (year, i) => [year ? ((year - 1950) / 84) * 1000 + 8 : 985, (i + 0.5) * 125]
const worlds = [
  ['AGI', 'Artificial General Intelligence', 'Learns any task a skilled person can learn.'],
  ['ASI', 'Artificial Superintelligence', 'Goes beyond the best experts in almost every field.'],
  ['AGSI', 'Artificial General Superintelligence', 'Our term. It asks its own questions and invents.']
]
// One chapter for each horizon: what it could do, how anyone could tell, and a small program that shows the idea.
const horizons = [
  {
    id: 'agi', name: 'AGI', title: 'It learns what it was never taught.',
    lead: 'Today a system is good at what it was trained for. A general one would meet a new problem and work it out.',
    can: [
      ['Learn on the job', 'Read the manual of an unknown machine, practise, and run it the same day.'],
      ['Cross every subject', 'Take one question through medicine, statistics and software without changing minds.'],
      ['Know its limits', 'Say “I am not sure”, then find out.']
    ],
    test: 'It matches skilled people on tasks it has never seen.',
    show: 'A robot lands on a world nobody told it about', caption: 'It throws, misses and works out how things fall there. Click anywhere to move the basket.'
  },
  {
    id: 'asi', name: 'ASI', title: 'It sees what experts miss.',
    lead: 'No person can hold a whole field in mind. A superintelligence would search all of it at once.',
    can: [
      ['Read everything', 'Find the two papers, decades apart, that answer each other.'],
      ['Search the impossible', 'Weigh millions of molecules or materials and name the few worth making.'],
      ['Plan whole systems', 'Balance a power grid, a city or a supply chain as one problem.']
    ],
    test: 'It outperforms leading specialists in many fields, not one.',
    show: 'One van, 70 stops: the shortest round trip', caption: 'There are more possible trips than atoms in the universe. It keeps improving the best one, then the van drives it.'
  },
  {
    id: 'agsi', name: 'AGSI', title: 'It discovers. It invents.',
    lead: 'The horizon we named. A mind that forms its own question, runs the experiment and gives the world something new.',
    can: [
      ['Ask first', 'Notice what nobody has explained, and make it a question that can be tested.'],
      ['Prove itself wrong', 'Design the experiment, run it, and throw away its own bad ideas.'],
      ['Hand it over', 'Give people a law, a medicine or a machine that any laboratory can check.']
    ],
    test: 'It matches years of work by large expert teams, and the results reproduce.',
    show: 'It finds a law of nature from twelve measurements', caption: 'Nobody tells it the law. It tries one idea after another, keeps the one that fits, and checks it on new measurements.'
  }
]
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
const roles = [
  ['Chief Technology Officer (CTO)', 'Turns research into systems that run, scale and can be trusted.'],
  ['CFO-designate', 'Plans capital, reporting and governance for long research.'],
  ['Research Scientist', 'Designs the experiments and tries to prove our own ideas wrong.'],
  ['Machine Learning Engineer', 'Builds, trains and measures the models.'],
  ['Full-Stack Engineer', 'Builds the tools the research and its users work with.'],
  ['Product Manager', 'Keeps each step useful to real people.'],
  ['UI/UX Designer', 'Makes powerful systems clear and calm to use.']
]
// What an investor asks first, answered before the mail. Facts only: no promise of results, dates or returns.
const answers = [
  ['Why now?', 'Spending on AI and on research is growing together, and India has opened public money and computing power to deep technology. That is the opening we want to work in.'],
  ['What is different here?', 'Most systems are trained once and then used. We ask a harder question: can a system keep what it has verified, and use it on a problem it has never met?'],
  ['How will you know it works?', 'Every horizon has a test that someone else can run. Independent researchers would compare results under matched conditions and record cost, failures and repeatability.'],
  ['What exists today?', 'An early research preview, a proposed architecture called OCIA and a plan in four steps. We have not reached AGI, and neither has anyone else.'],
  ['How can this become a business?', 'Each step is meant to be useful by itself. The first users are developers, on real debugging and maintenance work. Discovery and industry come after.'],
  ['What could go wrong?', 'This is long research. It can take more time than planned, cost more, or fail. So the steps are small, tested, and stop if safety tests fail.']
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
const live = h => `<figure class="glass live" data-live="${h.id}">
      <div class="bar"><i aria-hidden="true"></i><strong>Pre-${h.name} preview</strong><span>${h.show}</span></div>
      <div class="screen" aria-hidden="true"></div>
      <figcaption><strong class="said" aria-hidden="true">Runs live in your browser</strong>${h.caption} <span>An early step toward the idea, not ${h.name}, and not OCADE itself.</span></figcaption></figure>`
const scenes = [
  [
    'origin',
    'OCADE',
    `
    <div class="art" role="img" aria-label="A hand holding a glowing green planet circled by a ring of symbols.">
      <div class="planet" aria-hidden="true"></div>
      <div class="glyphs" aria-hidden="true">${['∑', '{ }', 'λ', 'π', '0x', '∫', '∞', '≔', '∂', '&lt;/&gt;', 'φ', 'Δ'].map(x => `<i>${x}</i>`).join('')}</div>
    </div>
    <div class="intro">
      <p class="label">AGI research <span>·</span> Bengaluru, India</p>
      <h1>We are not creating an invention. <em data-text="We are creating an inventor.">We are creating an inventor.</em></h1>
      <p class="sub">Welcome. We are researching machines that can learn, test their own ideas and help people discover what nobody knows yet.</p>
      <p class="hero-link"><a class="pill bright" href="#invest">Write to the founder</a></p>
      <form class="waitlist" id="waitlist" novalidate>
        <label for="waitlist-email">Join the waitlist for research updates.</label>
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
    'market',
    'The market',
    `<h2>The world is paying for intelligence. Next, it will pay for invention.</h2>
    <ol class="figures">${market.map(([value, before, after, line, source, href, chart]) => `<li>${chart}<p class="big"><span>${before}</span><span class="value">${value}</span><span>${after}</span></p><p>${line}</p><a href="${href}" target="_blank" rel="noopener">${source}</a></li>`).join('')}</ol>
    <p class="note">Public figures about the whole market, not a forecast for OCADE.</p>`
  ],
  [
    'now',
    'Why now',
    `<h2>The leaps are coming closer together.</h2>
    <div class="story"><svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-hidden="true"><path class="axis" d="M0 20H1000"/>${events.map(([year], i) => { const [x, to] = spot(year, i); return `<path class="thread" d="M${x.toFixed(0)} 20C${x.toFixed(0)} 95 ${to} 60 ${to} 150"/>` }).join('')}</svg>
    ${events.map(([year], i) => `<i class="year${year ? '' : ' next'}" style="left:${(spot(year, i)[0] / 10).toFixed(1)}%" aria-hidden="true"></i>`).join('')}
    <ol class="events">${events.map(([year, line]) => `<li${year ? '' : ' class="next"'}><strong>${year || 'Next'}</strong><p>${line}</p></li>`).join('')}</ol></div>`
  ],
  ['problem', 'The problem', `<h2>Eight challenges.</h2>${cards(0)}<p class="note">These are the problems that led us to this research, in India and beyond.</p>`],
  [
    'response',
    'Our response',
    `<h2>Create opportunity.</h2>${cards(1)}<p class="note">These are the outcomes we aim to test as research moves into products and industry.</p>`
  ],
  [
    'roadmap',
    'The vision',
    `<h2>Three horizons.</h2>
    <p class="notice">Research objectives, not achievements. No system has reached any of them, and there is no agreed definition of when one would.</p>
    <ol class="worlds">${worlds.map(([abbr, name, line]) => `<li><div class="orb" aria-hidden="true"></div><h3>${abbr}</h3><strong>${name}</strong><p>${line}</p></li>`).join('')}</ol>`
  ],
  ...horizons.map(h => [
    h.id,
    h.name,
    `<div class="split"><div><h2>${h.title}</h2><p class="lead">${h.lead}</p>
    <ul class="can">${h.can.map(([what, line]) => `<li><strong>${what}</strong>${line}</li>`).join('')}</ul>
    <p class="proof"><span>How we would know</span>${h.test}</p></div>
    ${live(h)}</div>`
  ]),
  [
    'universe',
    'Your turn',
    `<div class="lab"><div class="glass space" aria-hidden="true"></div>
    <div class="desk"><h2>Invent a law of nature. Watch it be discovered.</h2>
    <p>Draw how things push and pull each other. A small universe obeys. A program that sees only the dots must find your law, then say what happens next.</p>
    <div class="glass rule"><div class="pad" role="img" aria-label="Your law: how strongly two dots push or pull each other at each distance. Draw on it, or use the buttons below."><span>push</span><span>pull</span><span>near</span><span>far</span></div>
    <p class="key" aria-hidden="true"><span>Your law</span><span>What it has discovered</span></p></div>
    <div class="choices">${[['surprise', 'Invent one for me'], ['cells', 'Cells'], ['threads', 'Threads'], ['crystal', 'Crystals']].map(([law, name], i) => `<button class="pill${i ? '' : ' bright'}" type="button" data-law="${law}">${name}</button>`).join('')}</div>
    <p class="score" aria-hidden="true"></p><p class="said">Runs live in your browser</p>
    <p class="fine">Really computed, nothing is acted. A small preview of the idea, not AGSI.</p></div></div>`
  ],
  [
    'research',
    'How we get there',
    `<div class="split"><div><h2>How would an inventor learn?</h2>
    <p>Our proposed architecture, OCIA, asks whether a system can learn from a verified result and apply that knowledge to an unfamiliar task.</p>
    <p class="note">Independent researchers would compare performance under matched conditions, recording cost, failures and repeatability.</p></div>
    <ol class="ring">${loop.map(([title, detail], i) => `<li style="--angle:${i * 72}deg"><strong>${title}</strong> <span>${detail}</span></li>`).join('')}</ol></div>`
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
    `<h2>Our team.</h2>
    <div class="people">
      <article class="glass person lead-person"><div class="photo" role="img" aria-label="Photo of Haans Antoni coming soon">HA</div>
        <h3>Haans Antoni</h3><p class="label">Founder &amp; CEO</p><p>Founded CARCC to build OCADE. Leads the research direction and the company.</p></article>
      ${roles.map(([role, line]) => `<article class="glass person"><h3>${role}</h3><p>${line}</p></article>`).join('')}
    </div>`
  ],
  [
    'studio',
    'Bengaluru',
    `<div class="room" role="img" aria-label="A programmer wearing an OCADE shirt works at night beneath the stars."><div class="monitor" aria-hidden="true"><pre></pre></div><div class="steam" aria-hidden="true"></div></div>
    <blockquote>“Intelligence should not make humanity irrelevant. It should make humanity more capable than ever before.”</blockquote>`
  ],
  [
    'answers',
    'Before you write',
    `<div class="split"><div><h2>The questions we would ask, too.</h2><p>Straight answers, including the uncomfortable ones.</p></div>
    <div class="faq">${answers.map(([q, a], i) => `<details name="faq"${i ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></div>`
  ],
  [
    'invest',
    'Write to us',
    `<div class="end"><div class="orb home" aria-hidden="true"></div><h2>Build what comes next, with us.</h2>
    <p>If you want this research to exist, write to Haans. A few lines are enough.</p>
    <div class="actions"><a class="pill bright" id="email" href="${INVEST_MAILTO.replaceAll('&', '&amp;')}">Write to the founder</a></div>
    <p class="alt"><span id="address">${INVEST_EMAIL}</span><button class="link" id="copy" type="button">Copy email</button></p>
    <output role="status" aria-live="polite"></output>
    <p class="fine">Built in India. Built for the world. This page is information, not an <a href="/disclaimer">offer of securities</a>.</p>${siteFooter()}</div>`
  ]
]
const title = 'OCADE by CARCC – Research towards AGI'
const description = 'OCADE by CARCC: research toward AGI, ASI and AGSI. Built in India.'
export const sectionIds = scenes.map(s => s[0])
export const html = `<!doctype html><html lang="en" data-hue="${HUES[COLOUR]}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="https://ocade.in/">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:url" content="https://ocade.in/"><meta property="og:image" content="https://ocade.in/investor-assets/preview.jpg">
<meta property="og:image:alt" content="A hand holding a glowing green planet, with the words: We are creating an inventor."><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#060807">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
HERO_PRELOAD
<link rel="preload" as="font" href="/investor-assets/display.woff2" type="font/woff2" crossorigin>
<link rel="preload" as="font" href="/investor-assets/inter.woff2" type="font/woff2" crossorigin>
CRITICAL_CSS<noscript><style>.room{background-image:url(/investor-assets/studio.webp)}</style></noscript>
<script type="module" src="/investor-assets/page.js"></script></head>
<body><div class="opening" aria-hidden="true"><div class="seal">${mark(58).replace('fill="currentColor"', 'fill="currentColor" pathLength="1"')}<p>From Bengaluru, for the world</p></div></div><a class="skip" href="#main">Skip to content</a><div class="sky" aria-hidden="true"></div>
<header><a href="#origin" class="name">${mark(26)}OCADE <span class="by"><span>/</span> CARCC</span></a>
<nav aria-label="Sections"><a href="#market">Market</a><a href="#roadmap">Vision</a><a href="#research">Research</a><a href="#team">Team</a></nav>
<div class="actions-top"><button id="sound" type="button" aria-pressed="true" aria-label="Turn sound off"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8v4M6.5 5.5v9M10 3v14M13.5 6v8M17 8.5v3"/></svg></button><a class="pill" href="#invest">Invest</a></div></header>
<main id="main">${scenes.map(([id, title, content], i) => `<section id="${id}" aria-label="${title}" tabindex="-1"><div class="frame"><div class="inner">${i > 1 && i !== scenes.length - 1 ? `<p class="label chapter">${num(i - 2)} / ${title}</p>` : ''}${content}</div></div></section>`).join('')}</main>
<div class="cue" aria-hidden="true">Scroll down to continue<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="m3 6 6 6 6-6" stroke="currentColor" stroke-width="1.7"/></svg></div>
<dialog class="glass" aria-labelledby="status"><p id="status">OCADE is being updated. We'll be live soon.</p><button class="pill">Close</button></dialog>
</body></html>`
