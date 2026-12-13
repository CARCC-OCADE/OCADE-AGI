# G keyboard/a11y - https://ocade.in/home (Playwright chromium, read-only; no valid email submitted)
- Tab order: 28 stops, all visible, logical, wraps to skip link. Every link/button has 3px solid blue outline. PASS
- WEAK: email input uses default outline (auto 1px dark), not the 3px ring. Minor.
- Skip link: first Tab stop, href #main, Enter sets hash #main. PASS. Minor: activeElement stays BODY (main not tabindex=-1).
- Menu button (aria-controls=nav): aria-expanded false->true->false on Enter. PASS. Escape closes (false), focus returns to button. PASS.
- Menu button is also in desktop (1280px) tab order and visible. Check if intended.
- Form: invalid "notanemail" and empty -> #inv-msg role=status aria-live=polite shows "Enter a valid email address..."; focus on email input. PASS. Gap: aria-invalid absent, no aria-describedby.
- Reduced motion: 0 running animations. Cursor ring: no cursor/ring element found by class/id selectors, even without reduced motion (nothing to hide / not detectable). PASS (unverified ring).
- Zoom 200% (640x400) and 400% (320x256): no horizontal overflow. PASS. Screenshot z.png in scratchpad/pw.
