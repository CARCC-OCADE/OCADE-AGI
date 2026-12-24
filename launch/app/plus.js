// The "+" of the message box: Add files, Make something, Do something on a device, and one row for the box's own options.
import { saved } from './recipes.js'

/** What the next message can make instead of an answer. `open` is the section that makes it from the words. */
export const MAKES = {
  picture: { title: 'Picture', icon: 'image', ask: 'Describe the picture', open: '#/studio' },
  code: { title: 'Code', icon: 'code', ask: 'Describe the app or page', open: '#/code' }
}

/** Opens the menu. A part that is left out is not offered: files(accept), make(kind), task(), options: rows of the last menu. */
export function openPlus(ctx, anchor, { files, make, task, options = [] }) {
  const more = options.filter(Boolean)
  ctx.openMenu(anchor, [
    files && { label: 'Add' },
    files && { text: 'Files', sub: 'Word, Excel, PDF and more', icon: 'attach', run: () => files() },
    files && { text: 'Photo', icon: 'image', run: () => files('image/*') },
    make && { label: 'Make' },
    ...(make ? Object.entries(MAKES).map(([kind, m]) => ({ text: m.title, icon: m.icon, run: () => make(kind) })) : []),
    { label: 'Do' },
    task && { text: 'Task on a device', sub: 'OCADE Control does it for you', icon: 'control', run: task },
    { text: 'Repeat a saved job', icon: 'refresh', run: () => savedJobs(ctx, anchor) },
    more.length > 1 && '-',
    more.length > 1 && { text: 'Options for this chat', icon: 'settings', run: () => ctx.openMenu(anchor, more) }
  ])
}

/** The person's own jobs; one press types it in OCADE Control, ready to read and send. */
function savedJobs(ctx, anchor) {
  const mine = saved(ctx.state.account.id).slice(0, 8)
  ctx.openMenu(anchor, [
    { label: mine.length ? 'Saved jobs' : 'You have not saved a job yet' },
    ...mine.map(r => ({ text: r.title, icon: 'spark', run: () => ctx.useRecipe(r.goal) })),
    { text: 'See all jobs', icon: 'search', run: () => ctx.go('#/recipes') }
  ])
}
