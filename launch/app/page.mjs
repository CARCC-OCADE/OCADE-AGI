// The /app document. KEY is the Supabase publishable key, filled in by the Worker.
export const appHtml = key => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OCADE</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/app.css"><script type="module" src="/app.js"></script></head>
<body data-key="${key}">
<div class="sky" aria-hidden="true"></div>
<main id="login" class="card glass" hidden>
  <a class="brand" href="/">OCADE</a>
  <h1>Sign in</h1>
  <p class="muted">Use Google, or get a one-time code by email.</p>
  <button id="google" class="primary wide">Continue with Google</button>
  <div class="or"><span>or</span></div>
  <form id="email-form"><label for="email">Email address</label>
    <input id="email" type="email" required autocomplete="email" maxlength="254" placeholder="you@example.com">
    <button id="send-code" class="ghost wide">Email me a code</button></form>
  <form id="code-form" hidden><label for="code">Sign-in code</label>
    <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required>
    <button class="primary wide">Verify and continue</button></form>
  <p class="fine"><a href="/privacy">Privacy</a></p>
</main>
<div id="app" hidden>
  <header class="bar glass">
    <a class="brand" href="/">OCADE</a>
    <nav role="tablist">
      <button role="tab" data-tab="chat" aria-selected="true">Chat</button>
      <button role="tab" data-tab="computers" aria-selected="false">Computers</button>
      <button role="tab" data-tab="tasks" aria-selected="false">Tasks</button>
    </nav>
    <div class="me"><span id="who"></span><button id="sign-out" class="ghost small">Sign out</button></div>
  </header>
  <section id="chat" class="panel">
    <div class="head"><h2>Chat</h2><button id="new-chat" class="ghost small">New chat</button></div>
    <div id="messages" aria-live="polite"></div>
    <form id="chat-form" class="composer glass"><label class="sr" for="prompt">Message</label>
      <textarea id="prompt" rows="2" maxlength="20000" placeholder="Ask OCADE anything. Enter to send, Shift+Enter for a new line."></textarea>
      <button class="primary">Send</button></form>
  </section>
  <section id="computers" class="panel" hidden>
    <h2>Your computers</h2>
    <ol class="steps glass">
      <li>Download the OCADE Companion:
        <a class="pill-link" href="https://github.com/CARCC-OCADE/OCADE-AGI/releases/download/companion-latest/OCADE-Companion-Windows.exe">Windows</a>
        <a class="pill-link" href="https://github.com/CARCC-OCADE/OCADE-AGI/releases/download/companion-latest/OCADE-Companion-macOS.zip">macOS</a>
        <small class="muted">Or with Python 3.10+:</small><code>pip install "ocade-companion @ git+https://github.com/CARCC-OCADE/OCADE-AGI#subdirectory=apps/companion"</code></li>
      <li>Open it. It sits quietly in your system tray and asks for a pairing code.</li>
      <li>Get a pairing code below and enter it in the Companion.</li>
    </ol>
    <button id="pair" class="primary">Get pairing code</button>
    <div id="pair-box" class="glass code" hidden><span id="pair-code"></span><small>Valid for 10 minutes, once.</small></div>
    <ul id="devices" class="list"></ul>
  </section>
  <section id="tasks" class="panel" hidden>
    <h2>Tasks on your computer</h2>
    <form id="task-form" class="glass composer"><label class="sr" for="goal">Task</label>
      <textarea id="goal" rows="3" maxlength="4000" placeholder="e.g. Create a budget spreadsheet with 10 sheets for my shop, then open it."></textarea>
      <div class="row"><label for="device">Computer</label><select id="device"></select><button class="primary">Send task</button></div></form>
    <ul id="tasks" class="list"></ul>
  </section>
</div>
<div id="notice" role="status" aria-live="polite"></div>
</body></html>`
