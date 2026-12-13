/**
 * Help articles. Extracted mechanically from `_ssr/help-CN02GUdv.mjs` (`QUESTIONS`) and written
 * as data. Each answer was JSX in the bundle; here it is its flattened text. `words` is the
 * search vocabulary the bundle used, and it is kept verbatim.
 */
export interface HelpEntry {
  category: string;
  question: string;
  words: string;
  answer: string;
}

export const HELP_CATEGORIES = [
  "Getting started",
  "Chat",
  "JARVIS",
  "Devices",
  "Mobile",
  "Billing",
  "Privacy & security",
  "Troubleshooting",
] as const;

export const HELP_ENTRIES: readonly HelpEntry[] = [
  {
    category: "Getting started",
    question: "What is OCADE?",
    words: "chat jarvis library",
    answer: "OCADE by CARCC is an AI product with two places to work: Chat, for conversation, and JARVIS, which answers questions and does things on your computer or in your browser when you ask it to. Library holds the files and images you upload and the ones OCADE produces.",
  },
  {
    category: "Getting started",
    question: "Do I need an account?",
    words: "sign up look around",
    answer: "You can look around without one. Sending a message needs an account, because every answer counts against your allowance and that allowance belongs to an account rather than to a browser.",
  },
  {
    category: "Getting started",
    question: "How do I sign in?",
    words: "google email code password",
    answer: "Continue with Google, or use a six-digit code sent to your email address. There is no password to remember unless you choose to add one.",
  },
  {
    category: "Chat",
    question: "What do Auto, Online and Offline mean?",
    words: "mode online offline auto",
    answer: "Auto  picks for you.   Online  answers over the network.   Offline  works out the answer on your own device: your question is not sent to any AI provider. The chat itself is still saved to your account like any other, unless you turn on a temporary chat.",
  },
  {
    category: "Chat",
    question: "Does an offline chat leave my device?",
    words: "offline privacy temporary",
    answer: "The thinking does not — an offline answer is produced by the model installed in your browser, and nothing about the question is sent to an AI provider. Saving is separate: unless the chat is temporary, the question and the answer are stored in your account so you can read them on your other devices, and a file you attach goes to your Library. Turn on a temporary chat and none of that is written anywhere.",
  },
  {
    category: "Chat",
    question: "What is Offline Intelligence?",
    words: "offline install model",
    answer: "OCADE prepares itself to answer on your device the first time you use Chat on supported hardware. It installs once and is reused afterwards — a refresh, a new sign-in or an OCADE update does not prepare it again. You can remove it at any time from Settings. JARVIS works online only and never starts this download.",
  },
  {
    category: "Chat",
    question: "Are there keyboard shortcuts?",
    words: "keyboard shortcut new chat",
    answer: "Two. Press  kbd /  to put the cursor in the composer, and  kbd Ctrl  or   kbd Cmd  +  kbd Shift  +  kbd O  to start a new chat. Typing always wins: neither does anything while you are writing in a field.",
  },
  {
    category: "JARVIS",
    question: "What can JARVIS do?",
    words: "task browser computer files apps",
    answer: "Ask it anything and it answers. Ask it to do something — open a site, fill in a form, write a file, open an app — and it works on a computer or browser you connected, one step at a time, looking at the result after each step. You see what it is doing, and you can take over or stop at any moment.",
  },
  {
    category: "JARVIS",
    question: "How do Stop and Take Over work?",
    words: "stop take over pause resume continue",
    answer: "Stop  ends the task and the step that is running on your computer; JARVIS says “Stopped” once the computer confirms it.   Take Over  pauses JARVIS and hands the screen to you; press Resume when you are done and it continues from a fresh look at the page. Using your own mouse or keyboard also pauses it, unless you turned on Co-work for that computer.",
  },
  {
    category: "JARVIS",
    question: "When does JARVIS ask me first?",
    words: "confirm permission purchase payment delete",
    answer: "Before anything hard to undo or sensitive: deleting permanently, changing the system, opening an app set to Ask, submitting a payment, legal, medical or security form, or posting publicly. JARVIS never completes a purchase, never reads saved passwords, and hands CAPTCHA, one-time codes and passkeys to you.",
  },
  {
    category: "JARVIS",
    question: "Does JARVIS use my Chat allowance?",
    words: "usage allowance limit uses",
    answer: "No. JARVIS has its own allowance on the same plan. Each step that produced an answer or an action counts once; a step that failed or produced nothing is not charged.",
  },
  {
    category: "Devices",
    question: "How do I connect my computer?",
    words: "device agent install connect pair windows mac",
    answer: "Start the OCADE Device Agent on the computer. It opens OCADE so you can confirm the computer with one click — no codes or passwords. Check that the fingerprint OCADE shows matches the one the computer shows. Each computer gets its own key, and Remove in Devices ends its access at once.",
  },
  {
    category: "Devices",
    question: "Why is “Run commands” unavailable?",
    words: "terminal command unavailable windows mac",
    answer: "JARVIS runs commands only where your computer can keep them inside the one folder you chose. Until that is proven on Windows and macOS, JARVIS uses file and app actions there instead, and the switch says it is not available rather than pretending.",
  },
  {
    category: "Devices",
    question: "Can JARVIS work in my own browser?",
    words: "chrome own browser tabs sign-ins extension add-on",
    answer: "Yes, with no add-on. On a computer with the OCADE Device Agent, turn on “Use my own browser” for it under JARVIS › Devices. The first time, JARVIS opens your browser’s own permission page: turn the permission on and choose Allow when your browser asks, then press Continue. JARVIS then works with your own sign-ins, only in tabs it opens itself, and leaves your other tabs alone. Without it, JARVIS uses a separate browser of its own on that computer.",
  },
  {
    category: "Mobile",
    question: "Can I use OCADE on my phone?",
    words: "android iphone ipad home screen pwa bubble floating shortcut siri",
    answer: "Yes, in the browser. Add OCADE to your home screen to open it like an app. From your phone you can start, watch and stop work on a computer you connected, under Devices. The website does not control a phone's own apps; on Android, the OCADE app connects the phone to JARVIS as a device of its own, with the bubble over other apps. On a phone, a small JARVIS bubble floats over OCADE's pages. Drag it to either edge, tap it for the current task, Stop, or a quick question. It stays inside OCADE, not over other apps. Hide it from the bubble; Settings › Appearance brings it back. To open JARVIS from a shortcut, for example with Open URL in the iPhone Shortcuts app (which Siri can run by its name), use ocade.in/ocade-jarvis. Add ?voice=1 to start listening, or ?ask= followed by your words to have them ready in the box; JARVIS waits for you to press Send.",
  },
  {
    category: "Mobile",
    question: "Can OCADE notify me when it is closed?",
    words: "notification push alert reminder phone closed browser",
    answer: "Yes. Open Settings › Notifications and turn on “On this device” in each browser you want alerts in; your browser asks once. Security alerts always arrive; JARVIS results and reminders arrive when that kind is on. On iPhone and iPad, Apple shows them only for OCADE opened from the Home Screen. Signing out stops them in that browser.",
  },
  {
    category: "Billing",
    question: "How many requests do I get?",
    words: "free plan limit 28 reset",
    answer: "A free account has 28 successful requests in each 6 hour 28 minute window, shared across every device you sign in on. JARVIS has its own allowance on the same plan. One request you make counts once, however much work it takes OCADE to answer it.",
  },
  {
    category: "Billing",
    question: "Can I buy Pro or Max?",
    words: "pro max upgrade pay price",
    answer: "Plans and prices are on the  Pricing  page. Paid checkout is not open yet, and nothing is ever charged without it.",
  },
  {
    category: "Privacy & security",
    question: "What is two-step verification, and what if I lose my phone?",
    words: "two step 2fa authenticator code recovery codes lost phone locked out",
    answer: "Turn it on in Settings, under Account: signing in then also asks for a code from your authenticator app, so a stolen password alone cannot reach your account. When you turn it on, OCADE shows ten recovery codes once. Save them somewhere other than your phone. If you lose the phone, choose “I lost my authenticator” on the code screen and enter one: it turns two-step verification off and signs you out everywhere, then you sign in and set it up again. Each code works once, and you can make a new set in Settings at any time.",
  },
  {
    category: "Privacy & security",
    question: "Where is my data kept?",
    words: "data storage export delete",
    answer: "Your chats, files and settings are stored in your account. Only the offline model itself is kept in the browser. Data Controls in Settings can delete your conversations, delete your uploaded files and images, and export your account data.",
  },
  {
    category: "Privacy & security",
    question: "What does JARVIS send to OCADE?",
    words: "jarvis privacy screenshots page content",
    answer: "While a task you started runs, what JARVIS needs for it: the page or window it works in, its address and title, screenshots for the live view, and each step's result. Detailed activity is kept for 90 days. The  Privacy Policy  explains it in full.",
  },
  {
    category: "Privacy & security",
    question: "How do I delete my account?",
    words: "delete account close",
    answer: "Open Settings from your account menu and use Account, where “Delete your account” asks you to type the confirmation. Data Controls is next door and deletes your conversations or your files without closing the account. Deletion removes your account content; see the   Privacy Policy  for what is kept and for how long.",
  },
  {
    category: "Troubleshooting",
    question: "JARVIS says no computer is online",
    words: "no device offline not online",
    answer: "Start the OCADE Device Agent on your computer and keep it signed in, then ask again. If several computers are online, choose one in Devices. A computer shows Ready when it can work and Needs permission when every kind of work is turned off for it.",
  },
  {
    category: "Troubleshooting",
    question: "“Your computer has not confirmed the stop yet”",
    words: "stop confirm computer offline",
    answer: "The task is stopped in OCADE, but the computer did not answer within a few seconds — usually because it went to sleep or lost its connection. Nothing more is sent to it, and it ends the running step the moment it reconnects. Use STOP JARVIS in its tray icon to end it locally.",
  },
  {
    category: "Privacy & security",
    question: "How do I contact OCADE?",
    words: "contact support email grievance privacy request ticket",
    answer: "Dedicated support, privacy, security and grievance email addresses are not published yet: OCADE publishes an address only once it is activated and verified, and this answer will name it then. Until then, what you can do for your own account is in Settings: download a copy of your data, delete conversations, files or the whole account, and sign out every session.",
  },
  {
    category: "Troubleshooting",
    question: "Voice does not start",
    words: "voice microphone permission speech",
    answer: "Allow the microphone for ocade.in in your browser's site settings and press Voice again. If your browser cannot recognise speech, you can still type; if it cannot speak, answers stay as text.",
  },
];
