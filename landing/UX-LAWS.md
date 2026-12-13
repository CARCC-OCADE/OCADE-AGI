# 36 UX laws: mapping to the landing page

Applied only where relevant. No manipulative patterns (no fake urgency, counters or scarcity).

| Law | Implementation | Verified by |
|---|---|---|
| Jakob's Law | Standard sticky top nav, footer, mailto-free form | visual + keyboard run |
| Fitts's Law | 48px min targets, full-width mobile CTA | 320/390px screenshots |
| Hick's Law | 6 nav items, one primary CTA repeated | nav review |
| Miller's Law | Cards in groups of 3-4 | content review |
| Aesthetic-Usability | Restrained dark system, one accent | Lighthouse/axe |
| Doherty Threshold | No blocking JS, form shows "Sending..." at once | Lighthouse perf |
| Goal-Gradient | Roadmap list marks "Where we are" | content review |
| Peak-End | Strong closing CTA "Experience what comes next." | content review |
| Serial Position | Primary CTA first and last | content review |
| Von Restorff | Only primary buttons are blue-filled | CSS review |
| Zeigarnik | Roadmap shows planned work openly | content review |
| Tesler's Law | Form takes one field | form test |
| Postel's Law | Email trimmed on client, strictly validated on server | smoke.sh badmail |
| Occam's Razor | One page, no extra widgets | review |
| Pareto | Built/planned/invest answer main questions | review |
| Common Region | Cards group related text | visual |
| Proximity | Headings sit close to their copy | visual |
| Similarity | Same card/tag styles per status | visual |
| Uniform Connectedness | Roadmap spine line links stages | visual |
| Prägnanz | Simple geometry in hero | visual |
| Continuity | Vertical rhythm, aligned grid | visual |
| Closure | Wireframe solid implied by edges | visual |
| Figure-Ground | Dark ground, light text, blue focus | contrast (axe 0 violations) |
| Cognitive Load | Short sentences, one idea each | review |
| Progressive Disclosure | Detail in Discover; deck via form | review |
| Recognition over Recall | Labels on every control | axe |
| Visibility of Status | Form status via aria-live | form test |
| Consistency | Same CTA label everywhere | review |
| Error Prevention | Honeypot, validation before send | form test |
| User Control | Esc closes menu; reduced-motion respected | keyboard test |
| Feedback | Cursor ring grows over controls | pointer test |
| Affordances | Buttons look like buttons, links underlined | visual |
| Visual Hierarchy | h1 > h2 > h3, size scale | Lighthouse heading-order |
| Information Scent | Nav labels match section titles | review |
| Accessible Design | Skip link, focus ring, 4.5:1 contrast | axe 0 violations |
| Error Recovery | Clear message with example, focus returns to field | form test |
