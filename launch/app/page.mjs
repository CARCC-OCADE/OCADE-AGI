// The /app document. KEY is the Supabase publishable key, filled in by the Worker.
// The theme script is external (CSP has no 'unsafe-inline'), so the first paint uses the system theme.
export const appHtml = (key, v) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>OCADE</title><meta name="robots" content="noindex">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<link rel="stylesheet" href="/app.css?v=${v}"><script type="module" src="/app.js?v=${v}"></script></head>
<body data-key="${key}">
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="ocade-mark" viewBox="75 61 1050 1078"><path fill="currentColor" fill-rule="evenodd" d="M965 762 918 718 829 810 827 807 699 807 813 920 965 764ZM349 718 388 758 480 758 395 673ZM825 627 672 779 694 802 847 650ZM801 604 598 807 529 807 498 776 406 776 502 872 532 873 493 912 539 958 625 872 739 872 647 780 812 615ZM911 541 837 614 859 636 861 636 933 564ZM505 397 266 635 336 706 382 660 358 635 550 443ZM750 380 710 432 841 563 814 591 825 602 898 528ZM792 325 781 340 932 495 947 480ZM737 368 697 327 667 326 706 287 660 241 574 327 460 327 563 430 601 392 670 392 698 419ZM599 61 75 598 75 601 600 1138 800 933 753 887 599 1044 337 776 268 776 267 775 302 740 171 606 166 599 371 389 372 392 500 392 435 327 433 327 432 324 306 450 294 437 431 300 433 300 446 312 600 155 768 327 791 299 971 479 944 507 1033 599 1028 606 931 705 978 750 1124 601 1124 598Z"/></symbol></svg>
<div id="boot" class="boot" aria-hidden="true"><svg class="mark" width="44" height="44" aria-hidden="true" focusable="false"><use href="#ocade-mark"/></svg></div>
<a class="skip" href="#prompt">Skip to message</a>
<main id="login" class="auth" hidden>
  <div class="auth-card">
    <a class="logo" href="/"><svg class="mark" width="28" height="28" aria-hidden="true" focusable="false"><use href="#ocade-mark"/></svg>OCADE</a>
    <h1>Sign in to OCADE</h1>
    <p class="muted">Use your Google account, a one-time code by email, or your password.</p>
    <p id="login-offline" class="banner" hidden>You're offline. Connect to sign in. Once offline chat is set up, it works without internet.</p>
    <button id="google" class="btn primary wide" type="button">Continue with Google</button>
    <div class="or"><span>or</span></div>
    <form id="email-form"><label for="email">Email address</label>
      <input id="email" type="email" required autocomplete="email" maxlength="254" placeholder="you@example.com">
      <label for="password" class="pw" hidden>Password</label>
      <input id="password" class="pw" type="password" autocomplete="current-password" minlength="8" maxlength="128" hidden>
      <button id="send-code" class="btn wide">Email me a code</button>
      <button id="use-password" class="link-btn" type="button">Use a password instead</button></form>
    <form id="code-form" hidden><label for="code">6-digit code</label>
      <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required>
      <button class="btn primary wide">Verify and sign in</button></form>
    <p class="fine"><a href="/terms">Terms</a><span aria-hidden="true">·</span><a href="/privacy">Privacy</a><span aria-hidden="true">·</span><a href="/docs/">Documentation</a></p>
  </div>
</main>
<div id="app" class="shell" hidden>
  <aside id="sidebar" class="sidebar" aria-label="Sidebar">
    <div class="side-head">
      <a class="logo" href="/" title="OCADE home"><svg class="mark" width="26" height="26" aria-hidden="true" focusable="false"><use href="#ocade-mark"/></svg><span>OCADE</span></a>
      <button class="icon-btn" data-action="toggle-sidebar" aria-label="Close sidebar" title="Close sidebar (Ctrl+Shift+S)" data-icon="sidebar"></button>
    </div>
    <button id="new-chat" class="side-new" type="button" data-icon="plus"><span>New chat</span><kbd>Ctrl Shift O</kbd></button>
    <nav class="side-nav" aria-label="Main">
      <div class="side-modes" hidden><a href="#/online" data-nav="online" data-icon="chat">Online chat</a>
      <a href="#/offline" data-nav="offline" data-icon="offline">Offline chat<span id="offline-badge" class="pill">Not set up</span></a></div>
      <button type="button" data-action="search" data-icon="search">Search<kbd>Ctrl K</kbd></button>
      <a href="#/control" data-nav="control" data-icon="control">OCADE Control</a>
      <details id="explore" class="explore"><summary class="side-group" data-icon="spark">Explore</summary>
      <a href="#/library" data-nav="library" data-icon="library">Library</a>
      <a href="#/recipes" data-nav="recipes" data-icon="spark">Recipes</a>
      <a href="#/files" data-nav="files" data-icon="files">Files</a>
      <a href="#/projects" data-nav="projects" data-icon="folder">Projects</a>
      <a href="#/code" data-nav="code" data-icon="code">MADEE <span class="beta">Beta</span></a>
      <a href="#/studio" data-nav="studio" data-icon="image">Image Studio <span class="beta">Beta</span></a>
      <a href="#/business" data-nav="business" data-icon="chart">Business <span class="beta">Beta</span></a>
      <a href="#/study" data-nav="study" data-icon="library">Study <span class="beta">Beta</span></a>
      <a href="#/create" data-nav="create" data-icon="play">Content <span class="beta">Beta</span></a>
      <a href="#/devices" data-nav="devices" data-icon="devices">Connected devices</a>
      <a href="#/apps" data-nav="apps" data-icon="plug">Apps and connectors</a>
      </details>
      <h2 class="side-group" data-staff hidden>Admin</h2>
      <a href="#/admin" data-nav="admin" data-icon="chart" data-staff hidden>Owner dashboard</a>
      <a href="#/admin/roles" data-nav="staff" data-icon="shield" data-staff hidden>Staff</a>
    </nav>
    <section class="history" aria-labelledby="history-title">
      <div class="history-head"><h2 id="history-title">Chats</h2>
        <label class="sr" for="history-filter">Filter chats</label>
        <input id="history-filter" type="search" placeholder="Filter" autocomplete="off"></div>
      <div id="history" class="history-list"></div>
    </section>
    <div class="side-foot">
      <a id="meter" class="meter-card" href="#/settings/usage" hidden></a>
      <a href="#/settings" data-nav="settings" class="side-link" data-icon="settings">Settings</a>
      <button id="profile" class="profile" type="button" aria-haspopup="menu"><span id="avatar" class="avatar" aria-hidden="true"></span>
        <span class="who"><span id="who"></span><span id="net" class="net">Online</span></span></button>
    </div>
  </aside>
  <div class="scrim" data-action="toggle-sidebar" hidden></div>
  <div class="main">
    <header class="topbar">
      <button class="icon-btn open-side" data-action="toggle-sidebar" aria-label="Open sidebar" title="Open sidebar (Ctrl+Shift+S)" data-icon="menu"></button>
      <h1 id="view-title" class="view-title">OCADE</h1>
      <div id="top-actions" class="top-actions"></div>
      <button id="bell" class="icon-btn bell" type="button" aria-label="Notifications" title="Notifications" aria-haspopup="menu" data-icon="bell"><span id="bell-count" class="count" hidden></span></button>
      <button id="theme-toggle" class="icon-btn theme-btn" type="button" aria-label="Dark mode" title="Switch between light and dark"></button>
    </header>
    <div id="maintenance" class="strip warn" role="status" hidden>OCADE is being updated. Online features are paused for a few minutes; offline chat keeps working.</div>
    <div id="net-gate" class="strip" role="status" hidden>You're offline. Online chat and OCADE Control need the internet. <a href="#/offline">Use offline chat</a></div>
    <section id="chat-view" class="chat-view" hidden>
      <div id="scroller" class="scroller">
        <div id="offline-setup" class="setup" hidden>
          <h2>Chat without internet</h2>
          <p class="muted">Download the offline model once. It runs on this device: chats and images never leave it, and there is no daily limit. Every OCADE account in this browser can use it.</p>
          <p id="offline-unsupported" class="banner" hidden></p>
          <button id="offline-install" class="btn primary" type="button">Download offline model</button>
          <div id="offline-progress" class="progress" hidden><div class="bar"><div></div></div><span></span>
            <button id="offline-cancel" class="link-btn" type="button">Cancel</button></div>
        </div>
        <div id="empty" class="empty"></div>
        <div id="messages" class="thread" role="log" aria-live="polite" aria-relevant="additions"></div>
      </div>
      <div class="dock">
        <button id="to-bottom" class="icon-btn float" type="button" aria-label="Scroll to latest" data-icon="expand" hidden></button>
        <form id="composer" class="composer">
          <div id="attachments" class="attachments" aria-label="Attachments"></div>
          <label class="sr" for="prompt">Message</label>
          <div id="scope-chips" class="scope-chips" aria-label="Apps OCADE may use" hidden></div>
          <textarea id="prompt" rows="1" maxlength="20000" placeholder="Message OCADE"></textarea>
          <div class="composer-bar">
            <label class="icon-btn" id="attach" title="Attach files (Ctrl+U)" data-icon="attach"><span class="sr">Attach files</span>
              <input id="file" type="file" multiple hidden></label>
            <button id="tools" class="icon-btn" type="button" aria-label="More tools" title="More tools" data-icon="plus" popovertarget="tools-pop"></button>
            <div id="tools-pop" class="tools-pop" popover>
              <button id="web" type="button" aria-pressed="false" aria-label="Search the web" title="Search the web and cite sources" data-icon="search"><span>Search the web</span></button>
              <button id="temporary" type="button" aria-pressed="false" aria-label="Temporary chat" title="Temporary chat: not saved, no memory" data-icon="ghost"><span>Temporary chat</span></button>
              <button id="enhance" type="button" aria-label="Enhance prompt" title="Enhance prompt: rewrite it clearly (Ctrl+E)" data-icon="wand" hidden><span>Enhance prompt</span></button>
              <button id="talk" type="button" aria-label="Voice conversation" aria-pressed="false" title="Talk with OCADE hands-free" data-icon="speaker"><span>Voice conversation</span></button>
            </div>
            <div class="seg" id="mode-switch" role="radiogroup" aria-label="Chat mode" hidden>
              <button type="button" role="radio" data-mode="online">Online</button>
              <button type="button" role="radio" data-mode="offline">Offline</button>
            </div>
            <button id="model" class="model-pick" type="button" aria-haspopup="menu" title="Choose a model or offline mode"><span id="model-name">OCADE</span></button>
            <span id="context" class="context-ring" role="img" aria-label="Context used" hidden></span>
            <button id="team" class="model-pick team-pick" type="button" aria-pressed="false" title="Swarm: a Supervisor, Advisor and Monitor lead up to ten agents on one goal. Uses 4 tasks of your window." hidden>Swarm <span class="beta">Beta</span></button>
            <button id="perm" class="model-pick temp-pick" type="button" aria-haspopup="menu" title="How freely OCADE acts" data-icon="shield" hidden><span id="perm-name">Auto</span></button>
            <label class="sr" for="device">Device</label><select id="device" class="device-select" hidden></select>
            <span id="status" class="status" role="status"></span>
            <button id="mic" class="icon-btn" type="button" aria-label="Voice input" title="Voice input" data-icon="mic"></button>
            <button id="send" class="send" type="submit" aria-label="Send message" title="Send (Enter)" data-icon="send"></button>
          </div>
        </form>
        <p id="composer-note" class="note">OCADE can make mistakes. Check important information.</p>
      </div>
      <div id="drop" class="drop" hidden><p>Drop files to attach</p></div>
    </section>
    <section id="page" class="page" hidden></section>
  </div>
</div>
<div id="menu" class="menu" role="menu" hidden></div>
<dialog id="palette" class="dialog palette" aria-label="Search">
  <div class="palette-in"><span data-icon="search"></span><label class="sr" for="palette-input">Search chats and commands</label>
    <input id="palette-input" type="search" placeholder="Search chats, settings and commands" autocomplete="off"></div>
  <div id="palette-results" class="palette-results" role="listbox"></div>
  <p class="palette-foot"><kbd>↑</kbd><kbd>↓</kbd> to move · <kbd>Enter</kbd> to open · <kbd>Esc</kbd> to close</p>
</dialog>
<dialog id="ask-dialog" class="dialog"><form method="dialog">
  <h2 id="ask-title"></h2><p id="ask-text" class="muted"></p>
  <label id="ask-label" for="ask-input" hidden></label><input id="ask-input" maxlength="120" hidden>
  <div class="row end"><button value="cancel" class="btn" formnovalidate>Cancel</button><button id="ask-ok" value="ok" class="btn primary"></button></div>
</form></dialog>
<dialog id="setup-dialog" class="dialog"><form method="dialog">
  <h2>Set up offline chat?</h2>
  <p class="muted">Download the offline model once. Then OCADE answers without internet, reads images, and has no daily limit. You can do this later in Offline chat or Settings.</p>
  <div class="row end"><button value="later" class="btn">Not now</button><button value="setup" class="btn primary">Download</button></div>
</form></dialog>
<dialog id="connect-dialog" class="dialog connect" data-phase="opening"><form method="dialog">
  <div class="connect-orb" aria-hidden="true"><i></i><i></i><i></i></div>
  <section data-when="opening"><h2>Connect this computer</h2><p class="muted">If OCADE Companion is on this computer, open it: it connects to your account by itself.</p>
    <div class="row end"><button type="button" class="link-btn" data-action="need-companion">I don't have it yet</button><a id="open-companion" class="btn primary" href="#" aria-disabled="true">Open OCADE Companion</a></div></section>
  <section data-when="install"><h2>Add OCADE to this computer</h2>
    <p class="muted">Get the Companion once. It settles in the tray and connects to your account by itself. No code, nothing to type.</p>
    <div class="row end"><button type="button" class="btn primary" data-action="get-companion">Get OCADE Companion</button></div></section>
  <section data-when="waiting"><h2>Waiting for the Companion</h2><p class="muted">Open the download. This window closes when your computer is connected.</p></section>
  <section data-when="code"><h2>Pairing code</h2><p class="muted">For the Android app and iPhone setup. Works once, for 10 minutes.</p>
    <p id="pair-code" class="code"></p><div class="row end"><button type="button" class="btn" data-action="copy-pair">Copy</button></div></section>
  <div class="row between"><button type="button" class="link-btn" data-action="pair-code">Use a pairing code</button><button class="btn">Close</button></div>
</form></dialog>
<dialog id="terms-dialog" class="dialog terms"><form method="dialog">
  <div class="terms-mark" aria-hidden="true"><svg class="mark" width="40" height="40" aria-hidden="true" focusable="false"><use href="#ocade-mark"/></svg></div>
  <h2>Welcome to OCADE</h2>
  <p class="muted">Before you start, please read and accept how OCADE works.</p>
  <ul class="terms-points">
    <li>OCADE acts on your computer only for tasks you give it, and you can stop any task at any time.</li>
    <li>Your chats and files are protected. Online chat is processed by our AI providers; offline chat never leaves this device.</li>
    <li>Answers can be wrong. Check important information before you rely on it.</li>
  </ul>
  <label class="check"><input id="terms-agree" type="checkbox" required> <span>I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
  <label class="check"><input id="terms-notify" type="checkbox" checked> <span>Notify me about finished tasks and OCADE updates.</span></label>
  <div class="row end"><button id="terms-accept" value="ok" class="btn primary" disabled>Accept and continue</button></div>
</form></dialog>
<aside id="form-panel" class="form-panel" role="dialog" aria-modal="false" aria-labelledby="form-title" hidden></aside>
<div id="tour" class="tour" hidden></div>
<div id="agents" aria-live="polite"></div>
<div id="notice" class="toast" role="status" aria-live="polite"></div>
</body></html>`
