// Recipes: ready-made Swarm tasks in their own section. Pick one, or describe a job and the best matches
// rise to the top; run it in OCADE Control with Swarm on. People save their own, rate them and share a
// recipe as a link that adds it to someone else's list.

export const BUILT_IN = [
  { id: 'video-highlights', category: 'Video', title: 'Cut a highlight reel',
    goal: 'In the OCADE workspace, trim the best moments from each video into short clips, join them in order into highlights.mp4, add subtitles from a transcript you write, and make a thumbnail.',
    tags: 'video edit trim join reel youtube shorts subtitles thumbnail' },
  { id: 'video-shorts', category: 'Video', title: 'Turn one video into vertical shorts',
    goal: 'Split the long video in the OCADE workspace into 30-second parts, resize each for phones, add subtitles, and name them short-1.mp4, short-2.mp4 and so on.',
    tags: 'video shorts reels tiktok resize split subtitles' },
  { id: 'report', category: 'Research', title: 'Research and write a report',
    goal: 'Research the topic I give you from several angles at once, write each section in its own file, then combine them into report.docx with a summary and sources.',
    tags: 'research report write sources summary document' },
  { id: 'budget', category: 'Office', title: 'Build a monthly budget',
    goal: 'Create budget.xlsx with income, fixed costs, variable costs and savings sheets, realistic rows for a household in India, and totals on a summary sheet.',
    tags: 'excel spreadsheet budget money finance' },
  { id: 'invoices', category: 'Office', title: 'Prepare invoices from a list',
    goal: 'Read clients.xlsx in the OCADE workspace and write one invoice document per client with GST, numbered in order, then a summary sheet of totals.',
    tags: 'invoice gst billing clients excel documents' },
  { id: 'tidy', category: 'Files', title: 'Tidy the Downloads folder',
    goal: 'Open my Downloads folder and sort files into Documents, Images, Videos, Archives and Installers folders by type. Do not delete anything.',
    tags: 'files folders organise downloads clean sort' },
  { id: 'launch-kit', category: 'Business', title: 'Product launch kit',
    goal: 'For the product I describe, write a landing page text, five social posts, an email announcement, a press note and a one-page pitch, each in its own file.',
    tags: 'marketing launch social posts email pitch copy' },
  { id: 'study', category: 'Learning', title: 'Study pack for an exam',
    goal: 'For the subject I name, write chapter notes, 30 practice questions with answers, a one-page formula sheet and a two-week study plan as separate files.',
    tags: 'study exam notes questions learning plan' },
  { id: 'code-review', category: 'Code', title: 'Review a code folder',
    goal: 'Read the code project in the OCADE workspace, list bugs and risky spots with file and line, suggest fixes, and write review.md ordered by severity.',
    tags: 'code review bugs developer programming' }
]

const STORE = 'ocade.recipes'
const read = key => { try { return JSON.parse(localStorage.getItem(key)) ?? {} } catch { return {} } }

export function saved(account) {
  const all = read(STORE)
  return Array.isArray(all[account]?.mine) ? all[account].mine : []
}
export function ratings(account) {
  return read(STORE)[account]?.ratings || {}
}
function update(account, change) {
  const all = read(STORE)
  all[account] = change({ mine: [], ratings: {}, ...all[account] })
  localStorage.setItem(STORE, JSON.stringify(all))
}
export function addRecipe(account, recipe) {
  const clean = { id: 'mine-' + Date.now().toString(36), category: 'Mine', title: String(recipe.title).slice(0, 80).trim(),
    goal: String(recipe.goal).slice(0, 2000).trim(), tags: String(recipe.tags || '').slice(0, 200) }
  if (!clean.title || !clean.goal) throw new Error('A recipe needs a name and a task')
  update(account, s => ({ ...s, mine: [clean, ...s.mine.filter(r => r.goal !== clean.goal)] }))
  return clean
}
export function removeRecipe(account, id) {
  update(account, s => ({ ...s, mine: s.mine.filter(r => r.id !== id) }))
}
export function rate(account, id, stars) {
  update(account, s => ({ ...s, ratings: { ...s.ratings, [id]: Math.max(1, Math.min(5, stars)) } }))
}

/** How well a recipe fits what someone typed: shared words, title words count double, rating breaks ties. */
export function score(recipe, text, stars = 0) {
  const words = new Set(String(text).toLowerCase().match(/[a-z0-9]{3,}/g) || [])
  const title = recipe.title.toLowerCase()
  let points = 0
  for (const word of words) {
    if (title.includes(word)) points += 2
    else if ((recipe.goal + ' ' + recipe.tags).toLowerCase().includes(word)) points += 1
  }
  return points * 10 + stars
}

// A shared recipe travels in the link itself, so sharing needs no account or server.
export function shareLink(recipe) {
  const data = btoa(unescape(encodeURIComponent(JSON.stringify({ title: recipe.title, goal: recipe.goal, tags: recipe.tags }))))
  return `${location.origin}/app#/recipes/${encodeURIComponent(data)}`
}
export function fromLink(data) {
  try {
    const r = JSON.parse(decodeURIComponent(escape(atob(data))))
    return r && typeof r.title === 'string' && typeof r.goal === 'string' ? r : null
  } catch {
    return null
  }
}
