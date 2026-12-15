// The /app document. KEY is the Supabase publishable key, filled in by the Worker.
export const appHtml = key => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>OCADE</title><meta name="robots" content="noindex"><meta name="theme-color" content="#0b0d14">
<link rel="icon" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script></head>
<body data-key="${key}">
<main id="login" class="auth" hidden>
  <div class="auth-card">
    <a class="logo" href="/"><span class="mark">O</span>OCADE</a>
    <h1>Welcome to OCADE</h1>
    <p class="muted">Sign in with Google, or get a one-time code by email.</p>
    <p id="login-offline" class="banner" hidden>No internet connection. Connect to sign in. After a one-time setup, offline chat works anywhere.</p>
    <button id="google" class="btn primary wide">Continue with Google</button>
    <div class="or"><span>or</span></div>
    <form id="email-form"><label for="email">Email address</label>
      <input id="email" type="email" required autocomplete="email" maxlength="254" placeholder="you@example.com">
      <button id="send-code" class="btn wide">Email me a code</button></form>
    <form id="code-form" hidden><label for="code">Sign-in code</label>
      <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required>
      <button class="btn primary wide">Verify and continue</button></form>
    <p class="fine"><a href="/privacy">Privacy</a> · <a href="/docs/">Docs</a></p>
  </div>
</main>
<div id="app" class="shell" hidden>
  <nav class="rail" aria-label="OCADE">
    <a class="logo" href="/"><span class="mark">O</span><span class="word">OCADE</span></a>
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="chat"><i>💬</i><span>Chat</span></button>
      <button role="tab" data-tab="offline"><i>✈️</i><span>Offline</span></button>
      <button role="tab" data-tab="computers"><i>🖥️</i><span>Computers</span></button>
      <button role="tab" data-tab="tasks"><i>⚡</i><span>PC control</span></button>
      <button role="tab" data-tab="remote"><i>🖥️</i><span>Remote PC</span></button>
      <button role="tab" data-tab="phone"><i>📱</i><span>Phone</span></button>
      <button role="tab" data-tab="settings"><i>⚙️</i><span>Settings</span></button>
    </div>
    <div class="me"><span id="net" class="net"></span><span id="who"></span><a id="staff-link" class="btn small" href="/admin" hidden>Staff dashboard</a></div>
  </nav>
  <section id="chat" class="panel" data-online>
    <header class="head"><h2>Chat</h2><button id="new-chat" class="btn small">New chat</button></header>
    <div id="messages" class="thread" aria-live="polite"></div>
    <form id="chat-form" class="composer"><label class="sr" for="prompt">Message</label>
      <textarea id="prompt" rows="1" maxlength="20000" placeholder="Ask OCADE anything"></textarea>
      <button class="btn primary">Send</button></form>
  </section>
  <section id="offline" class="panel">
    <header class="head"><h2>Offline chat</h2><span id="offline-badge" class="badge">Not set up</span></header>
    <div id="offline-setup" class="card setup">
      <h3>Use OCADE without internet</h3>
      <p class="muted">A one-time download of about 363 MB. Afterwards OCADE chats and understands images with no internet, no limits, and nothing leaves this device. Every OCADE account in this browser shares it.</p>
      <button id="offline-install" class="btn primary">Set up offline mode</button>
      <div id="offline-progress" class="progress" hidden><div></div><span></span></div>
    </div>
    <div id="offline-thread" class="thread" aria-live="polite"></div>
    <form id="offline-form" class="composer" hidden>
      <label class="btn small attach" title="Add an image"><input id="offline-image" name="image" type="file" accept="image/*" hidden>📎</label>
      <span id="offline-image-name" class="chip" hidden></span>
      <label class="sr" for="offline-prompt">Message</label>
      <textarea id="offline-prompt" rows="1" maxlength="8000" placeholder="Ask anything, works offline"></textarea>
      <button class="btn primary">Send</button></form>
  </section>
  <section id="computers" class="panel" data-online>
    <header class="head"><h2>Your computers</h2></header>
    <ol class="card steps">
      <li>Download the OCADE Companion:
        <a class="btn small" href="/download/windows">Windows</a> <a class="btn small" href="/download/macos">macOS</a></li>
      <li>Open it. It waits in the system tray for a pairing code.</li>
      <li>Get a pairing code here and enter it in the Companion.</li>
    </ol>
    <button class="btn primary" data-pair>Get pairing code</button>
    <ul class="list" data-devices="pc"></ul>
  </section>
  <section id="tasks" class="panel" data-online>
    <header class="head"><h2>PC control</h2></header>
    <form class="card composer task-form" data-kind="pc"><label class="sr" for="tasks-goal">Task</label>
      <textarea id="tasks-goal" name="goal" rows="3" maxlength="4000" placeholder="e.g. Create a budget spreadsheet with 10 sheets for my shop, then open it."></textarea>
      <div class="row"><select id="tasks-device" name="device" aria-label="Computer"></select><button class="btn primary" disabled>Send task</button></div></form>
    <ul class="list" data-tasks="pc"></ul>
  </section>
  <section id="remote" class="panel" data-online>
    <header class="head"><h2>Remote PC</h2></header>
    <p class="muted">Tell your computer what to do. It works while the OCADE Companion is running there.</p>
    <details class="card"><summary>Set up a computer</summary>
      <p>On the computer, download the OCADE Companion
        (<a href="/download/windows">Windows</a> or <a href="/download/macos">macOS</a>), open it,
        then enter the pairing code from here.</p>
      <button class="btn primary" data-pair>Get pairing code</button>
    </details>
    <ul class="list" data-devices="pc"></ul>
    <form class="card composer task-form" data-kind="pc"><label class="sr" for="remote-goal">Task</label>
      <textarea id="remote-goal" name="goal" rows="3" maxlength="4000" placeholder="e.g. Write tomorrow's meeting notes and open them."></textarea>
      <div class="row"><select id="remote-device" name="device" aria-label="Computer"></select><button class="btn primary" disabled>Send</button></div></form>
    <ul class="list" data-tasks="pc"></ul>
  </section>
  <section id="phone" class="panel" data-online>
    <header class="head"><h2>Phone control</h2></header>
    <details class="card"><summary>Set up a phone</summary>
      <p><strong>Android:</strong> install the small OCADE bubble, turn it on in Settings → Accessibility, then enter a pairing code.
        <a class="btn small" href="/download/android">Download for Android</a></p>
      <p><strong>iPhone:</strong> plug it into a Mac running the OCADE Companion once, turn on Developer Mode, then run
        <code>ocade-companion --iphone pair CODE</code>. After that it works over Wi-Fi.</p>
      <button class="btn primary" data-pair>Get pairing code</button>
    </details>
    <ul class="list" data-devices="phone"></ul>
    <form class="card composer task-form" data-kind="phone"><label class="sr" for="phone-goal">Task</label>
      <textarea id="phone-goal" name="goal" rows="3" maxlength="4000" placeholder="e.g. Open Settings and turn on dark mode."></textarea>
      <div class="row"><select id="phone-device" name="device" aria-label="Phone"></select><button class="btn primary" disabled>Send task</button></div></form>
    <ul class="list" data-tasks="phone"></ul>
  </section>
  <section id="settings" class="panel">
    <header class="head"><h2>Settings</h2></header>
    <div class="card"><h3>Offline mode</h3><p id="settings-offline" class="muted"></p>
      <div class="row"><button id="settings-install" class="btn primary">Set up offline mode</button>
        <button id="settings-remove" class="btn danger">Remove offline model</button></div></div>
    <div class="card"><h3>View</h3><p class="muted">OCADE detects phones and computers automatically.</p>
      <div class="row" role="radiogroup"><label><input type="radio" name="view" value="auto"> Automatic</label>
        <label><input type="radio" name="view" value="phone"> Phone</label><label><input type="radio" name="view" value="pc"> PC</label></div></div>
    <div class="card"><h3>Accounts on this device</h3><ul id="accounts" class="list"></ul>
      <button id="sign-out" class="btn">Sign out</button></div>
  </section>
  <div id="net-gate" class="gate" hidden><div class="card"><h3>No internet connection</h3>
    <p class="muted">This needs the internet. Offline chat keeps working without it.</p>
    <button class="btn primary" data-goto="offline">Open offline chat</button></div></div>
</div>
<dialog id="setup-dialog" class="dialog"><form method="dialog">
  <h3>Use OCADE without internet?</h3>
  <p class="muted">Set up offline mode once (about 363 MB). Then OCADE works in airplane mode, with text and images, and no limits. You can also do it later from Offline or Settings.</p>
  <div class="row"><button value="later" class="btn">Not now</button><button value="setup" class="btn primary">Set up offline mode</button></div>
</form></dialog>
<dialog id="pair-dialog" class="dialog"><form method="dialog">
  <h3>Pairing code</h3><p id="pair-code" class="code"></p><p class="muted">Valid for 10 minutes, once.</p>
  <div class="row"><button class="btn primary">Done</button></div></form></dialog>
<div id="notice" role="status" aria-live="polite"></div>
</body></html>`
