import { COLOUR, INVEST_EMAIL, INVEST_GMAIL } from '../config.mjs'
import { HUES } from './colour.mjs'
import { mark, siteFooter } from './footer.mjs'
const challenges = [
  ['AI is taking jobs: over 60% of India’s formal jobs could be automated by 2030.', 'Create new industries that need people.'],
  ['Low salaries, low buying power.', 'Good salaries, spent wherever people choose.'],
  ['Good ideas die on paper.', 'Take ideas all the way to a finished product.'],
  ['Many diseases still have no cure.', 'Search millions of possible medicines.'],
  ['Energy is costly and pollutes.', 'Find new ways to make and store power.'],
  ['Cyber attacks keep rising.', 'Find the weak points before attackers do.'],
  ['Government services are slow.', 'Quicker answers and quicker services.'],
  ['India buys its key technology from abroad.', 'Invent it, own it and make it in India.'],
  ['Research takes years and crores.', 'Test thousands of ideas on a computer first.'],
  ['Expert help is only for a few.', 'An expert for every person, in simple words.']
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
  ['2.7', '$', ' trillion', 'The whole market: worldwide spending on AI in 2026, up 49.5% in one year. ₹251 lakh crore.', 'Gartner forecast, September 2026', 'https://www.gartner.com/en/newsroom/press-releases/2026-09-16-gartner-forecasts-worldwide-ai-spending-to-grow-49-point-5-percent-in-2026',
    bars([['2025', 1.79, '1.8'], ['2026', 2.67, '2.7'], ['2027', 3.64, '3.6']], 3.64)],
  ['64', '$', ' billion', 'What we can sell into: AI models and platforms in 2026, up 63% in one year. ₹5.9 lakh crore.', 'Gartner forecast, July 2026', 'https://www.gartner.com/en/newsroom/press-releases/2026-07-20-gartner-forecasts-worldwide-ai-platforms-and-models-market-to-grow-63-percent-in-2026',
    bars([['2025', 39, '39'], ['2026', 64, '64']], 64)],
  ['17', '$', ' billion', 'India, our first market: AI by 2027, about three times its size in 2025. ₹1.6 lakh crore.', 'BCG, 2025', 'https://web-assets.bcg.com/e4/14/440d165648a29f02376854919b4d/indias-triple-ai-imperative.pdf',
    grid(17, 1, 'One square: $1 billion')],
  ['3.4', '$', ' trillion', 'The market after AGSI: world spending on research and development in 2026. ₹316 lakh crore.', 'WIPO, September 2026', 'https://www.wipo.int/pressroom/en/articles/2026/article_0014.html',
    grid(17, 2, 'One square: $100 billion')]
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
  ['AGI', 'Artificial General Intelligence', 'Open to the public. Learns new skills and solves problems it has never seen.'],
  ['ASI', 'Artificial Superintelligence', 'Open to the public. Goes beyond the best experts in almost every field.'],
  ['AGSI', 'Artificial General Superintelligence', 'Stays inside CARCC. Asks its own questions, discovers and invents.']
]
const minds = [
  ['A person', ['Knows one or two fields deeply', 'Tests a few ideas a year', 'Passes knowledge on slowly']],
  ['Tools today', ['Know many fields', 'Repeat and mix what is known', 'Wait for a question']],
  ['Superintelligence', ['Joins every field at once', 'Tests thousands of new ideas', 'Asks its own questions']]
]
const chain = [
  ['Discover', 'AGSI finds a new principle and a design'],
  ['Prove', 'Scientists, engineers'],
  ['Make', 'Operators, technicians, quality staff'],
  ['Sell', 'Sales teams, delivery, shops'],
  ['Repair', 'Service teams, trainers, parts makers']
]
// Tata Steel heritage and the census of 2001. The drawings only stand for a village, a factory and a city.
const town = [
  ['1907', 'A village', 'Tata chooses Sakchi for its steel plant.', 'M0 90V78l9-9 9 9v12M34 90V80l8-8 8 8v10M96 90V78l9-9 9 9v12M150 90V81l8-8 8 8v9'],
  ['1912', 'A factory', 'Tata makes its first steel here. Salaries begin.', 'M0 90V80l8-8 8 8v10M30 90V52l16 11V52l16 11V52l16 11V90M88 90V22h9v68M106 90V34h9v56M126 90V80l8-8 8 8v10M150 90V74h18v16'],
  ['2001', 'A city', 'About one million people live here. It is named Jamshedpur, after Jamsetji Tata.', 'M0 90V58h14v32M18 90V40h15v50M37 90V20h13v70M54 90V48h17v42M75 90V8h14v82M93 90V34h15v56M112 90V52h13v38M129 90V26h14v64M147 90V44h11v46M162 90V60h10v30']
]
const income = ['Subscriptions', 'Pay as you go', 'Pay per use', 'API access', 'Enterprise plans', 'Government services', 'Cyber security services', 'Campus and lab plans', 'Licensing', 'Leasing', 'Contracts', 'Collaborations', 'Custom models for industries', 'Training and certification', 'Marketplace commission', 'Royalties on inventions']
const users = ['Individuals', 'Software developers', 'Researchers', 'Companies', 'Industries', 'Creators', 'Students', 'Campuses and institutes', 'Government', 'Cyber security teams']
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
    test: '20 tasks it has never seen, judged by outside experts. The pass mark is 16, and you see the result.',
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
    lead: 'It learns like a person, then goes where no person has been. What an inventor could give the world:',
    can: [
      ['New laws and principles', 'Patterns in nature that nobody has explained yet, found and then tested.'],
      ['New materials and medicines', 'Millions of combinations searched, and the few worth making named.'],
      ['New kinds of computers', 'For example, one that runs on light, to be faster and stay cooler.'],
      ['Machines never imagined', 'Fields connected that no single person can hold in mind at once.']
    ],
    test: 'It matches years of work by large expert teams, and the results reproduce.',
    show: 'It finds a law of nature from twelve measurements', caption: 'Nobody tells it the law. It tries one idea after another, keeps the one that fits, and checks it on new measurements.'
  }
]
const milestones = [
  ['Today', 'A base model', 'It is offline today. The next step is fine-tuning.'],
  ['Month 1 to 3', 'Build pre-AGI', 'Fine-tuned to plan, test, remember and learn. Outside experts test it.'],
  ['Month 4 to 6', 'Public launch', 'Free to try. People use it, review it and pay for it.'],
  ['Month 6 to 11', 'Complete AGI', 'Built with those reviews, stronger every week.'],
  ['From month 12', 'ASI, then AGSI', 'ASI for the public. AGSI only with us, once AGI is live and earning.'],
  ['After AGSI', 'Our factories', 'Inventions become products, and products become jobs.']
]
const principles = [
  ['Protect', 'AGSI never leaves the company. Access is restricted and recorded.'],
  ['Test', 'Outside experts test each release, and may stop it if safety tests fail.'],
  ['Release', 'People approve every sensitive step.']
]
const roles = [
  ['Chief Technology Officer (CTO)', 'Turns research into systems that run, scale and can be trusted.'],
  ['CFO-designate', 'Plans capital, reporting and governance for long research.'],
  ['Research Scientist', 'Designs the experiments and tries to prove our own ideas wrong.'],
  ['Machine Learning Engineer', 'Builds, trains and measures the models.'],
  ['Full-Stack Engineers', 'Build the tools the research and its users work with.'],
  ['Product Manager', 'Keeps each step useful to real people. Joining next.'],
  ['UI/UX Designer', 'Makes powerful systems clear and calm to use.']
]
// What an investor asks first, answered before the mail. Nothing here about the round, returns or targets in money: those belong in
// a private meeting, because a public offer of shares is not allowed.
const answers = [
  ['What can I do with it on launch day?', 'Give it a problem. For example, a business with high delivery costs gets tested fixes and a plan.'],
  ['How will we know it works?', '20 tasks it has never seen, judged by outside experts. The pass mark is 16. You see the result.'],
  ['What exists today?', 'A base model. It is offline, and the next step is fine-tuning. We have not reached AGI, and neither has anyone else.'],
  ['Why can the giants not do this?', 'They are ahead on models and money, and they lead on answers. We put everything into one goal: a superintelligence that invents.'],
  ['Who pays first?', 'Individuals, developers, companies, industries, creators, campuses and government. It is free to try.'],
  ['How do you keep it safe?', 'People approve every sensitive step. AGSI never leaves the company. Outside experts test each release.'],
  ['Where are you weak today?', 'No product in people’s hands yet, no revenue yet, a small team, and rivals far bigger than us. AGSI is the hardest step, so we begin it only after AGI is live and earning.']
]
const write = `href="${INVEST_GMAIL.replaceAll('&', '&amp;')}" target="_blank" rel="noopener"`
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
      <p class="sub">Welcome. We are building towards AGSI: a superintelligence that invents, and gives people work.</p>
      <p class="hero-link"><a class="pill bright" ${write}>Write to the founder</a></p>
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
    <ol class="events">${events.map(([year, line]) => `<li${year ? '' : ' class="next"'}><strong>${year || 'Next'}</strong><p>${line}</p></li>`).join('')}</ol></div>
    <p class="note">India has opened the door too: <a href="https://pib.gov.in/PressReleasePage.aspx?PRID=2186327" target="_blank" rel="noopener">₹1 lakh crore for research and innovation</a>, and <a href="https://pib.gov.in/PressReleasePage.aspx?PRID=2209737" target="_blank" rel="noopener">more than 38,000 GPUs</a> for researchers and start-ups.</p>`
  ],
  ['problem', 'The problem', `<h2>Ten problems the world still has.</h2>${cards(0)}<p class="note">Jobs open to automation: <a href="https://niti.gov.in/sites/default/files/2025-10/Roadmap_for_Job_Creation_in_the_AI_Economy.pdf" target="_blank" rel="noopener">NITI Aayog, 2025</a>.</p>`],
  [
    'response',
    'Our response',
    `<h2>What we aim to do about them.</h2>${cards(1)}<p class="note">These are our aims. We will show what works as we go.</p>`
  ],
  [
    'mind',
    'What it means',
    `<h2>Not a faster assistant. A mind that finds what people have not found.</h2>
    <div class="trio">${minds.map(([who, points]) => `<article class="glass"><h3>${who}</h3><ul>${points.map(x => `<li>${x}</li>`).join('')}</ul></article>`).join('')}</div>
    <p class="note">Superintelligence is our goal, not something that exists. AGSI is the one we are building towards.</p>`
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
    'work',
    'Work for people',
    `<h2>One invention, work for thousands of hands.</h2>
    <p class="lead">Example: a computer that runs on light. The machine finds the idea. People do everything after that.</p>
    <ol class="flow">${chain.map(([step, who], i) => `<li class="glass"><span>${num(i)}</span><h3>${step}</h3><p>${who}</p></li>`).join('')}</ol>
    <p class="note"><strong>Jobs counter:</strong> we will report how many jobs we create, every month, next to our revenue.</p>`
  ],
  [
    'city',
    'It has happened before',
    `<h2>How steel gave a whole city purchasing power.</h2>
    <ol class="town">${town.map(([year, what, line, d]) => `<li><svg viewBox="-4 0 180 96" aria-hidden="true"><path pathLength="1" d="${d}"/><path class="ground" pathLength="1" d="M-4 91H176"/></svg><strong>${year}</strong><h3>${what}</h3><p>${line}</p></li>`).join('')}</ol>
    <p class="lead">Salaries came first. Then shops, schools, homes and other businesses, because people had money to spend. We want to do that with inventions.</p>
    <p class="note">History told by <a href="https://www.tatasteel.com/heritage/heritage.html" target="_blank" rel="noopener">Tata Steel</a>. CARCC is not connected with Tata.</p>`
  ],
  [
    'income',
    'How it earns',
    `<h2>We never sell the inventor. We sell what it invents.</h2>
    <div class="sources"><article class="glass"><p class="label">Source 1, from AGI and ASI</p><h3>Intelligence people pay to use</h3><ul class="chips">${income.map(x => `<li>${x}</li>`).join('')}</ul></article>
    <article class="glass"><p class="label">Source 2, from AGSI</p><h3>Our own products</h3><ul><li>Our inventions, sold as products</li><li>Made in our own factories</li><li>Sold in India and the world</li><li>New jobs in every factory</li></ul></article></div>
    <p class="label who">Who will use it</p><ul class="chips">${users.map(x => `<li>${x}</li>`).join('')}</ul>
    <p class="note">This is our plan. A rival can copy a product. The steps that created it never leave the company.</p>`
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
    'Our roadmap',
    `<h2>We are not starting from zero.</h2>
    <div class="timeline"><i class="path" aria-hidden="true"></i><ol>${milestones.map(([when, step, line]) => `<li><strong>${when}</strong><h3>${step}</h3><p>${line}</p></li>`).join('')}</ol></div>
    <p class="note">Months count from the day our funding round closes. These dates are our targets, and each release depends on its safety tests.</p>`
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
      <article class="glass person lead-person"><div class="photo" aria-hidden="true">${mark(30)}</div>
        <h3>Founder &amp; CEO</h3><p>Founded CARCC to build OCADE. Leads the research direction and the company.</p></article>
      ${roles.map(([role, line]) => `<article class="glass person"><h3>${role}</h3><p>${line}</p></article>`).join('')}
    </div><p class="note">More people are joining: product, finance and more engineers.</p>`
  ],
  [
    'studio',
    'Bengaluru',
    `<div class="room" role="img" aria-label="A programmer wearing an OCADE shirt works at night beneath the stars."><div class="monitor" aria-hidden="true"><pre></pre></div><div class="steam" aria-hidden="true"></div></div>
    <blockquote>“Intelligence should give people work, not take it.”</blockquote>`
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
    <p>We are looking for partners, not only money. Our plan and our numbers are shared in person. A few lines are enough to begin.</p>
    <div class="actions"><a class="pill bright" id="email" ${write}>Write to the founder</a></div>
    <p class="alt"><span id="address">${INVEST_EMAIL}</span><button class="link" id="copy" type="button">Copy email</button></p>
    <output role="status" aria-live="polite"></output>
    <p class="fine">Built in India. Built for the world. This page is information, not an <a href="/disclaimer">offer of securities</a>.</p>${siteFooter()}</div>`
  ]
]
const title = 'OCADE by CARCC – Research towards AGI'
const description = 'Building towards AGSI: a superintelligence that invents, and gives people work. Built in India by CARCC.'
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
