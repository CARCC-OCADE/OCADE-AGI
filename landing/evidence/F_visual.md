# F visual: https://ocade.in/home (9 widths, shots in shots_f/). No horizontal overflow at any width.

1. [All widths] canvas.fx polyhedron draws over hero copy (h1 + p); wire lines cross "intelligence", "partners who", "want India" (320-1440). Lowers legibility.
   CSS: `.hero .fx{opacity:.35;pointer-events:none;z-index:0} .hero h1,.hero p,.hero .actions{position:relative;z-index:1}`; <768px: `.hero .fx{opacity:.18}` or shift object to top-right.
2. [>=1024] hero content starts x=309 while header/sections align at x=184 -> hero left edge misaligned with every other section.
   CSS: `.hero .inner{max-width:1072px;margin-inline:auto;padding-inline:24px}` (same container as `.built`/`.planned`).
3. [All] hero ~828px tall with large empty bands above/below text (mobile ~150px above eyebrow, ~140px below CTA).
   CSS: `.hero{min-height:0;padding-block:clamp(64px,10vh,120px)}`.
4. [<=430] Hero CTAs stack with unequal widths (Continue ~218px, Explore ~209px, text link below), looks ragged.
   CSS: `@media(max-width:480px){.hero .actions{flex-direction:column;align-items:stretch}.hero .actions .btn{width:100%;text-align:center}}`.
5. [<=430] Invest form: submit button "Contact Us About Investment" wraps to 2 lines in cramped btn with tight line-height; email input has no visible placeholder/contrast border (dark on dark).
   CSS: `.invest form button{white-space:normal;line-height:1.3;padding:14px 16px;min-height:48px}` `.invest input{border-color:#4a5160}`.
6. [<=430] Section/card spacing: stacked cards gap ~20px but section padding ~90px+ top; headings in "Discover" use tight 1.05 line-height vs body; fine but "Trust" bullet list has no card, inconsistent vs other sections (minor).
7. [320-390] Footer columns stacked into single long column (3 groups, ~480px); could use 2-col grid.
   CSS: `@media(max-width:600px){footer .cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}}`.
8. [>=1366] "A research company, built in India." and CTA sections are left-aligned with large empty right half (1920 especially); acceptable but sparse; consider `max-width` text + side visual. Low priority.
9. [1920] Content max-width ~1072px leaves ~400px empty each side; fine, canvas fx not scaled with it (verify at 1920.png).
