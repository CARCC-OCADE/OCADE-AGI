// The plugin directory of the web app, and the reader for ocade-plugin.json files people bring themselves.
// A plugin is an MCP server plus what OCADE should know to use it well. The format is described in
// website/docs/user-guide/features/app-plugins.md; launch/plugins/ holds an example to copy.
// auth: 'oauth' signs in on the service's own page, 'none' needs nothing, 'token' takes a key.
// `app`: the service only accepts apps its owner registered (OCADE_OAUTH_CLIENTS); until then a key works.
const p = (id, group, name, url, auth, description, starter, extra = {}) => ({ id, group, name, url, auth, description, starter, ...extra })
export const PLUGINS = [
  p('toolkit', 'By OCADE', 'OCADE Toolkit', 'https://ocade.in/mcp', 'none', 'Exact arithmetic, unit conversion, world time, date maths and secure IDs.', 'What is 18% GST on ₹24,999, and what time is it in Tokyo?', {
    instructions: 'Use calculate for every sum with more than one step, convert for units, world_time for clocks in other cities and date_math for days between dates.' }),
  p('github', 'Code', 'GitHub', 'https://api.githubcopilot.com/mcp/', 'oauth', 'Repositories, issues, pull requests and code search.', 'Summarise my open pull requests', { app: true, tokenHelp: 'https://github.com/settings/personal-access-tokens' }),
  p('linear', 'Code', 'Linear', 'https://mcp.linear.app/mcp', 'oauth', 'Issues, projects and cycles.', 'What is assigned to me this week?'),
  p('sentry', 'Code', 'Sentry', 'https://mcp.sentry.dev/mcp', 'oauth', 'Errors, traces and releases.', 'What are the newest unresolved errors?'),
  p('vercel', 'Code', 'Vercel', 'https://mcp.vercel.com', 'oauth', 'Projects, deployments and logs.', 'Why did my last deployment fail?'),
  p('netlify', 'Code', 'Netlify', 'https://netlify-mcp.netlify.app/mcp', 'oauth', 'Sites, deploys and forms.', 'List my sites and their last deploy'),
  p('supabase', 'Code', 'Supabase', 'https://mcp.supabase.com/mcp', 'oauth', 'Databases, tables, functions and logs.', 'Which tables does my project have?'),
  p('cloudflare', 'Code', 'Cloudflare', 'https://mcp.cloudflare.com/mcp', 'oauth', 'Workers, DNS, storage and analytics.', 'List my Workers'),
  p('huggingface', 'Code', 'Hugging Face', 'https://huggingface.co/mcp', 'oauth', 'Models, datasets, Spaces and papers.', 'Find small speech models with an open licence'),
  p('context7', 'Code', 'Context7', 'https://mcp.context7.com/mcp', 'none', 'Current documentation for thousands of libraries.', 'How do I stream a response in Next.js?'),
  p('deepwiki', 'Code', 'DeepWiki', 'https://mcp.deepwiki.com/mcp', 'none', 'Questions about any public GitHub repository.', 'How does facebook/react schedule updates?'),
  p('cloudflare-docs', 'Code', 'Cloudflare Docs', 'https://docs.mcp.cloudflare.com/mcp', 'none', 'Search the Cloudflare documentation.', 'How do Durable Object alarms work?'),
  p('canva', 'Design', 'Canva', 'https://mcp.canva.com/mcp', 'oauth', 'Create, find and export designs.', 'Make a poster for a weekend food festival'),
  p('webflow', 'Design', 'Webflow', 'https://mcp.webflow.com/mcp', 'oauth', 'Sites, pages and CMS items.', 'List the pages on my site'),
  p('wix', 'Design', 'Wix', 'https://mcp.wix.com/mcp', 'oauth', 'Sites, stores and bookings.', 'What sold best in my store this month?'),
  p('notion', 'Work', 'Notion', 'https://mcp.notion.com/mcp', 'oauth', 'Pages, databases and comments.', 'Find my meeting notes from last week'),
  p('atlassian', 'Work', 'Jira and Confluence', 'https://mcp.atlassian.com/v1/mcp', 'oauth', 'Issues, sprints and team pages.', 'What is blocking the current sprint?'),
  p('monday', 'Work', 'monday.com', 'https://mcp.monday.com/mcp', 'oauth', 'Boards, items and updates.', 'Show overdue items on my boards'),
  p('airtable', 'Work', 'Airtable', 'https://mcp.airtable.com/mcp', 'oauth', 'Bases, tables and records.', 'Summarise my content calendar base'),
  p('intercom', 'Work', 'Intercom', 'https://mcp.intercom.com/mcp', 'oauth', 'Customer conversations and contacts.', 'What are customers asking about today?'),
  p('granola', 'Work', 'Granola', 'https://mcp.granola.ai/mcp', 'oauth', 'Meeting notes and transcripts.', 'What did we decide in my last meeting?'),
  p('zapier', 'Work', 'Zapier', 'https://mcp.zapier.com/api/v1/connect', 'oauth', 'Gmail, Calendar, Sheets, Slack and thousands of other apps, through the actions you pick in Zapier.', 'Add tomorrow at 10 to my calendar: call the bank'),
  p('asana', 'Work', 'Asana', 'https://mcp.asana.com/v2/mcp', 'oauth', 'Tasks, projects and goals.', 'What are my tasks due today?', { app: true }),
  p('hubspot', 'Work', 'HubSpot', 'https://mcp.hubspot.com/', 'oauth', 'Contacts, companies and deals.', 'Which deals close this month?', { app: true }),
  p('box', 'Work', 'Box', 'https://mcp.box.com/mcp', 'oauth', 'Files and folders.', 'Find the latest contract draft', { app: true }),
  p('stripe', 'Money', 'Stripe', 'https://mcp.stripe.com', 'oauth', 'Payments, customers and invoices.', 'How much did we bill last month?'),
  p('paypal', 'Money', 'PayPal', 'https://mcp.paypal.com/mcp', 'oauth', 'Invoices, orders and payouts.', 'List my unpaid invoices'),
  p('square', 'Money', 'Square', 'https://mcp.squareup.com/mcp', 'oauth', 'Sales, catalogue and customers.', 'What were yesterday’s sales?'),
  p('exa', 'Search', 'Exa', 'https://mcp.exa.ai/mcp', 'none', 'Web search with page contents.', 'Find recent papers on solid-state batteries')
]

/** Reads an ocade-plugin.json. Returns the plugin, or throws with a sentence for the person who opened the file. */
export function readPlugin(text) {
  let m
  try {
    m = JSON.parse(text)
  } catch {
    throw new Error('That file is not valid JSON.')
  }
  const line = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('That file is not an OCADE plugin.')
  if (m.version !== 1) throw new Error('This plugin needs "version": 1.')
  const name = line(m.name, 60),
    url = line(m.server?.url, 500)
  if (!name) throw new Error('This plugin has no name.')
  if (!/^https:\/\/[^/]+\.[^/]+/i.test(url)) throw new Error('This plugin has no public https server address.')
  const auth = ['oauth', 'token', 'none'].includes(m.server.auth) ? m.server.auth : 'oauth'
  return { name, url, auth, description: line(m.description, 200), instructions: line(m.instructions, 4000), starter: line(m.starter, 200) }
}
