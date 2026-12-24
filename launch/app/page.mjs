// The /app document. KEY is the Supabase publishable key, filled in by the Worker.
// `boot` is what the first paint needs, so it is in the page itself: boot.css, boot.js and the parts of app.js to fetch at once.
export const appHtml = (key, v, boot) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>OCADE</title><meta name="robots" content="noindex">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0f0f10" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<style>${boot.css}</style><script>${boot.js}</script>
<link rel="preload" as="style" href="/app.css?v=${v}">${boot.parts.map(p => `<link rel="modulepreload" href="${p}">`).join('')}</head>
<body data-key="${key}">
<div id="boot" class="boot"><div class="b-side" aria-hidden="true"><div class="b-logo"><span class="mark">O</span>OCADE</div>
  <div class="b-pulse b-nav"><i class="b-new"></i><i></i><i style="--w:52%"></i><i style="--w:66%"></i><i style="--w:44%"></i></div><div class="b-pulse b-me"><i></i><i style="width:55%"></i></div></div>
<div class="b-main"><div class="b-top b-pulse" aria-hidden="true"><i class="b-menu"></i><i style="width:96px"></i></div>
  <div class="b-in b-pulse" aria-hidden="true"><i style="width:60%;height:20px"></i><i style="width:90%"></i><i class="b-field"></i><i class="b-field"></i><i class="b-field"></i></div>
  <div class="b-dock" aria-hidden="true"><div class="b-box"></div></div><p class="b-say" role="status"></p></div><span class="mark b-mark" aria-hidden="true">O</span></div>
<link id="appcss" rel="stylesheet" href="/app.css?v=${v}"><script id="appjs" type="module" src="/app.js?v=${v}"></script>
<a class="skip" href="#prompt">Skip to message</a>
<main id="login" class="auth" hidden>
  <div class="auth-card">
    <a class="logo" href="/"><span class="mark" aria-hidden="true">O</span>OCADE</a>
    <h1>Sign in to OCADE</h1>
    <p class="muted auth-lead">New here? The same buttons create your free account.</p>
    <p id="login-offline" class="banner" hidden>You're offline. Connect to sign in. Once offline chat is set up, it works without internet.</p>
    <button id="google" class="btn primary wide" type="button">Continue with Google</button>
    <div class="or"><span>or</span></div>
    <form id="email-form"><label for="email">Email address</label>
      <input id="email" type="email" required autocomplete="email" maxlength="254" placeholder="you@example.com">
      <label for="password" class="pw" hidden>Password</label>
      <input id="password" class="pw" type="password" autocomplete="current-password" minlength="8" maxlength="128" hidden>
      <button id="send-code" class="btn wide">Email me a code</button>
      <button id="use-password" class="link-btn" type="button">Use a password instead</button></form>
    <form id="code-form" hidden><p>We sent a code to <strong id="code-to"></strong>. If it is not there in a minute, look in spam.</p>
      <label for="code">6-digit code</label>
      <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required>
      <button class="btn primary wide">Verify and sign in</button>
      <button id="code-back" class="link-btn" type="button">Send again or change the address</button></form>
    <button class="btn wide" type="button" data-install hidden>Install app</button>
    <p class="fine"><a href="/terms">Terms</a><span aria-hidden="true">·</span><a href="/privacy">Privacy</a><span aria-hidden="true">·</span><a href="/docs/">Documentation</a></p>
  </div>
</main>
<div id="app" class="shell" hidden>
  <aside id="sidebar" class="sidebar" aria-label="Sidebar">
    <div class="side-head">
      <a class="logo" href="/" title="OCADE home"><span class="mark" aria-hidden="true">O</span><span>OCADE</span></a>
      <button class="icon-btn" data-action="toggle-sidebar" aria-label="Close sidebar" title="Close sidebar (Ctrl+Shift+S)" data-icon="sidebar"></button>
    </div>
    <button id="new-chat" class="side-new" type="button" data-icon="plus"><span>New chat</span><kbd>Ctrl Shift O</kbd></button>
    <div class="side-scroll">
    <nav class="side-nav" aria-label="Main">
      <a href="#/online" data-nav="online" data-icon="chat">Online chat</a>
      <a href="#/offline" data-nav="offline" data-icon="offline">Offline chat<span id="offline-badge" class="pill">Not set up</span></a>
      <a href="#/control" data-nav="control" data-icon="control">OCADE Control</a>
      <button type="button" data-action="search" data-icon="search">Search<kbd>Ctrl K</kbd></button>
      <h2 class="side-group"><button type="button" data-group="workspace" aria-expanded="true"><span>Workspace</span><small aria-hidden="true">Library, files, projects</small></button></h2>
      <a href="#/library" data-nav="library" data-in="workspace" data-icon="library">Library</a>
      <a href="#/recipes" data-nav="recipes" data-in="workspace" data-icon="spark">Recipes</a>
      <a href="#/files" data-nav="files" data-in="workspace" data-icon="files">Files</a>
      <a href="#/projects" data-nav="projects" data-in="workspace" data-icon="folder">Projects</a>
      <h2 class="side-group"><button type="button" data-group="studios" aria-expanded="true"><span>Studios</span><small aria-hidden="true">Code, images, office, video</small></button></h2>
      <a href="#/code" data-nav="code" data-in="studios" data-icon="code">MADEE <span class="beta">Beta</span></a>
      <a href="#/studio" data-nav="studio" data-in="studios" data-icon="image">Image Studio <span class="beta">Beta</span></a>
      <a href="#/business" data-nav="business" data-in="studios" data-icon="chart">Business <span class="beta">Beta</span></a>
      <a href="#/study" data-nav="study" data-in="studios" data-icon="library">Study <span class="beta">Beta</span></a>
      <a href="#/create" data-nav="create" data-in="studios" data-icon="play">Content <span class="beta">Beta</span></a>
      <a href="#/board" data-nav="board" data-in="studios" data-icon="board">Whiteboard <span class="beta">Beta</span></a>
      <h2 class="side-group"><button type="button" data-group="connections" aria-expanded="true"><span>Connections</span><small aria-hidden="true">Devices, skills, apps</small></button></h2>
      <a href="#/devices" data-nav="devices" data-in="connections" data-icon="devices">Connected devices</a>
      <a href="#/skills" data-nav="skills" data-in="connections" data-icon="spark">Skills</a>
      <a href="#/activity" data-nav="activity" data-in="connections" data-icon="history">Activity</a>
      <a href="#/permissions" data-nav="permissions" data-in="connections" data-icon="shield">Permissions</a>
      <a href="#/apps" data-nav="apps" data-in="connections" data-icon="plug">Apps and connectors</a>
      <h2 class="side-group" data-staff hidden>Admin</h2>
      <a href="#/admin" data-nav="admin" data-icon="chart" data-staff hidden>Owner dashboard</a>
      <a href="#/admin/roles" data-nav="staff" data-icon="shield" data-staff hidden>Staff</a>
    </nav>
    <section class="history" aria-labelledby="history-title">
      <div class="history-head"><h2 id="history-title">Chats</h2></div>
      <div id="history" class="history-list"></div>
    </section>
    </div>
    <div class="side-foot">
      <a id="meter" class="meter-card" href="#/settings/usage" hidden></a>
      <button id="install-app" class="side-link" type="button" data-icon="download" data-install hidden>Install app</button>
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
    <div id="update-strip" class="strip update" role="status" hidden></div>
    <div id="net-gate" class="strip" role="status" hidden><span id="net-gate-text"></span> <a id="net-gate-link" href="#/offline">Use offline chat</a></div>
    <section id="chat-view" class="chat-view" hidden>
      <div id="scroller" class="scroller">
        <div id="offline-setup" class="setup" hidden>
          <h2>Chat without internet</h2>
          <p class="muted">Download the offline model once (about 250 MB, best on Wi-Fi). It runs on this device: chats and images never leave it, and there is no daily limit. Every OCADE account in this browser can use it.</p>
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
            <button type="button" class="icon-btn" id="attach" title="Attach files (Ctrl+U)" data-icon="attach"><span class="sr">Attach files</span></button>
            <input id="file" type="file" multiple hidden>
            <div class="seg" id="mode-switch" role="radiogroup" aria-label="Chat mode">
              <button type="button" role="radio" data-mode="online">Online</button>
              <button type="button" role="radio" data-mode="offline">Offline</button>
            </div>
            <button id="model" class="model-pick" type="button" aria-haspopup="menu" title="Choose a model"><span id="model-name">OCADE</span></button>
            <button id="tools" class="icon-btn" type="button" aria-label="More tools" aria-expanded="false" aria-controls="composer" title="More tools" data-icon="plus"></button>
            <button id="web" class="model-pick temp-pick" type="button" aria-pressed="false" aria-label="Search the web" title="Search the web and cite sources" data-icon="search"><span>Search</span></button>
            <span id="context" class="context-ring" role="img" aria-label="Context used" hidden></span>
            <button id="temporary" class="model-pick temp-pick" type="button" aria-pressed="false" aria-label="Temporary chat" title="Temporary chat: not saved, no memory" data-icon="ghost"><span>Temporary</span></button>
            <label class="sr" for="device">Device</label><select id="device" class="device-select" hidden></select>
            <button id="perm" class="model-pick temp-pick" type="button" aria-haspopup="menu" title="How freely OCADE acts" data-icon="shield" hidden><span id="perm-name">Auto</span></button>
            <button id="team" class="model-pick team-pick" type="button" aria-pressed="false" title="Swarm: a Supervisor, Advisor and Monitor lead up to ten agents on one goal. Uses 4 tasks of your window." hidden>Swarm <span class="beta">Beta</span></button>
            <span id="status" class="status" role="status"></span>
            <button id="enhance" class="icon-btn" type="button" aria-label="Enhance prompt" title="Enhance prompt: rewrite it clearly (Ctrl+E)" data-icon="wand" hidden></button>
            <button id="mic" class="icon-btn" type="button" aria-label="Voice input" title="Voice input" data-icon="mic"></button>
            <button id="talk" class="icon-btn" type="button" aria-label="Voice conversation" aria-pressed="false" title="Talk with OCADE hands-free" data-icon="speaker"></button>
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
  <div id="palette-results" class="palette-results" role="listbox" aria-label="Results"></div>
  <p class="palette-foot"><kbd>↑</kbd><kbd>↓</kbd> to move · <kbd>Enter</kbd> to open · <kbd>Esc</kbd> to close</p>
</dialog>
<dialog id="ask-dialog" class="dialog"><form method="dialog">
  <h2 id="ask-title"></h2><p id="ask-text" class="muted"></p>
  <label id="ask-label" for="ask-input" hidden></label><input id="ask-input" maxlength="120" hidden>
  <div class="row end"><button value="cancel" class="btn" formnovalidate>Cancel</button><button id="ask-ok" value="ok" class="btn primary"></button></div>
</form></dialog>
<dialog id="connect-dialog" class="dialog connect sheet" data-phase="opening" aria-label="Connect a device"><form method="dialog">
  <div class="connect-orb" aria-hidden="true"><i></i><i></i><i></i></div>
  <section data-when="opening"><h2 id="connect-this">Connect this computer</h2><p id="connect-this-text" class="muted"></p>
    <div class="row end"><button type="button" class="link-btn" data-action="need-companion">I don't have it yet</button><a id="open-companion" class="btn primary" href="#" aria-disabled="true">Open OCADE Companion</a></div></section>
  <section data-when="install" id="connect-get"></section>
  <section data-when="waiting"><h2>Waiting for the device</h2><p class="muted">Open the download. This window closes when the device is connected.</p>
    <div class="row end"><button type="button" class="link-btn" data-action="download-again">Show the download again</button></div></section>
  <section data-when="iphone"><h2>This iPhone is connected</h2><p class="muted">You are signed in, so you can chat here and send tasks to your computer. Apple does not let any web app control other iPhone apps.</p>
    <div class="row end"><button type="button" class="btn primary" data-action="connect-computer">Connect my computer</button></div>
    <p class="muted">To control the iPhone itself you need a Mac with OCADE Companion, Developer Mode and a trusted cable connection. This is an advanced option in Connected devices.</p></section>
  <section data-when="other" id="connect-other"></section>
  <div class="row between"><button type="button" class="link-btn" data-action="other-device">Connect another device</button><button class="btn">Close</button></div>
</form></dialog>
<dialog id="terms-dialog" class="dialog terms"><form method="dialog">
  <div class="terms-mark" aria-hidden="true">O</div>
  <h2>Welcome to OCADE</h2>
  <p class="muted">Before you start, please read and accept how OCADE works.</p>
  <ul class="terms-points">
    <li>OCADE acts on your computer only for tasks you give it, and you can stop any task at any time.</li>
    <li>Your chats and files are protected. Online chat is processed by our AI providers; offline chat never leaves this device.</li>
    <li>Answers can be wrong. Check important information before you rely on it.</li>
  </ul>
  <label class="check"><input id="terms-agree" type="checkbox" required> <span>I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
  <div class="row end"><button id="terms-accept" value="ok" class="btn primary" disabled>Accept and continue</button></div>
</form></dialog>
<aside id="form-panel" class="form-panel" role="dialog" aria-modal="false" aria-labelledby="form-title" hidden></aside>
<div id="tour" class="tour" hidden></div>
<div id="agents" aria-live="polite"></div>
<div id="notice" class="toast" role="status" aria-live="polite"></div>
</body></html>`
