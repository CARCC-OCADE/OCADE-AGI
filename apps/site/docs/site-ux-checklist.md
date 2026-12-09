# Site UX checklist

Each rule from the UX pass, where it is applied, and the test or check that covers it.
Paths are relative to `apps/site/`.

## Layout and visual system

| Rule | Applied in | Covered by |
|---|---|---|
| 4/8px spacing scale | `src/index.css` `--space-1`…`--space-8` (4–64px) | Visual review; no test |
| One type scale | `src/index.css` `--text-sm`…`--text-2xl` (14/16/20/24/32px), one `--leading` (24px) | Visual review; no test |
| 60-30-10 colour | `src/index.css` `--bg` (60), `--surface`/`--fg`/`--muted`/`--line` (30), `--accent` and `--danger` (10); dark mode overrides | Visual review; no test |
| Borders before shadows | `src/index.css` header comment and `.button`, `.session-row`, `.dialog`, `.danger` use 1px `--line` borders; no `box-shadow` in the stylesheet | Grep at review time; no test |
| Touch and pointer targets 44px | `src/index.css` `--target`, applied to `.button` and inputs | Visual review |
| Fitts: full-width primary action on small screens | `src/index.css` `@media (max-width: 480px)` (`.actions`, `.stack`) | `e2e/smoke.spec.ts` overflow test at 375px |
| Layouts 375px–1280px, no horizontal overflow | `src/index.css` breakpoints; `src/components/Layout.tsx` | `e2e/smoke.spec.ts` "every route fits 375px and 1280px" (5 routes × 2 widths) |

## Forms and labels

| Rule | Applied in | Covered by |
|---|---|---|
| Visible labels on every input | `src/pages/SignIn.tsx` ("Email address"), `src/pages/VerifyCode.tsx` ("Six-digit code"), `src/pages/Settings.tsx` ("Provider API key"), `src/pages/Account.tsx` ("Type DELETE to confirm") | `src/pages/ux-rules.test.tsx` "gives every input … an accessible name" (6 pages); `e2e/smoke.spec.ts` `expectEveryFieldLabelled` |
| Placeholders only for format hints | No `placeholder` attribute is used on any page; format is stated in the label or the field error | Grep at review time |
| Blur-first validation | Email format on blur in `SignIn.tsx`; six digits on blur in `VerifyCode.tsx`; key format on blur in `Settings.tsx`; DELETE on blur in `Account.tsx` | `e2e/smoke.spec.ts` email code sign-in and delete tests |
| Errors clear when the value becomes valid | `Account.tsx` clears the confirmation error on the matching value; `aria-invalid` and `aria-describedby` on each field | `e2e/smoke.spec.ts` delete test |

## Buttons and copy

| Rule | Applied in | Covered by |
|---|---|---|
| Verb-first buttons, no OK, Submit or Proceed | "Continue with Google", "Email me a sign-in code", "Verify code", "Get a pairing code", "Save key", "Delete account", "Delete my account", "End session on {agent}" | `src/pages/ux-rules.test.tsx` "uses no generic OK, Submit or Proceed button labels" (6 pages); `e2e/smoke.spec.ts` overflow test checks the same on 5 routes |
| Non-blaming errors with a way forward | `VerifyCode.tsx` `describeCodeFailure` ("That code did not work … Send a new code and try again."); `Account.tsx` `describeDeleteFailure` ("Your account is unchanged. Try again…"); `Settings.tsx` ("Your key was not saved. Check your connection…"); `AuthCallback.tsx` "Try again" link | `e2e/smoke.spec.ts` rejected code and Google callback tests |

## Loading

| Rule | Applied in | Covered by |
|---|---|---|
| No indicator under 100ms | `src/components/Loading.tsx` `INLINE_AFTER_MS = 100`, `loadingStageAt` | `src/components/Loading.test.tsx` |
| Inline status from 100ms to 1s | `Loading.tsx` `LoadingState` stage `inline` (`role="status"`) | `Loading.test.tsx` |
| Skeleton rows after 1s, hidden from assistive tech | `Loading.tsx` stage `skeleton` (`aria-hidden` rows, status text); `.skeleton` in `index.css` | `Loading.test.tsx` |
| Timers run only while a request is active | `Loading.tsx` `useLoadingStage` | `Loading.test.tsx` (fake timers) |
| Used on session and device lists | `src/pages/Account.tsx` (sessions), `src/pages/ConnectComputer.tsx` (computers) | Manual review |

## Empty states

| Rule | Applied in | Covered by |
|---|---|---|
| Empty states say what to do next | `ConnectComputer.tsx` ("No computers yet. Get a pairing code above…"); `Account.tsx` ("Sessions on other browsers and devices appear here."); `Task.tsx` ("No events yet. Send an instruction to start a task…", "No result yet…", "No files yet…") | Manual review |

## Keyboard and focus

| Rule | Applied in | Covered by |
|---|---|---|
| Visible focus rings | `src/index.css` `:focus-visible` outline | Visual review |
| Skip link to main content | `src/components/Layout.tsx` "Skip to content" to `#main`; `.skip-link` in `index.css` | Skip link target `main#main` is asserted on 5 routes (`e2e/smoke.spec.ts` overflow test) |
| Dialogs trap focus and restore it | `src/components/Dialog.tsx`: focus moves in on open, Tab and Shift+Tab wrap, Escape closes, opener regains focus | `src/components/Dialog.test.tsx` (6 tests); `e2e/smoke.spec.ts` delete test opens the dialog from its button |
| Dialog is named and modal | `Dialog.tsx` `role="dialog"`, `aria-modal`, `aria-labelledby` | `Dialog.test.tsx` |

## Motion

| Rule | Applied in | Covered by |
|---|---|---|
| Honour reduced motion | `src/index.css` `@media (prefers-reduced-motion: reduce)` disables skeleton animation and transitions | Visual review |

## Laws of UX

| Law | How it is applied |
|---|---|
| Jakob's law | Standard header with brand link and a "Primary" nav; sign-in is a familiar email-code and Google pair |
| Fitts's law | 44px targets (`--target`); full-width primary action on narrow screens |
| Hick's law | One primary action per section; the managed/BYOK choice is a single radio group |
| Miller's law | Sessions and computers show 7 rows (`src/lib/grouping.ts` `GROUP_SIZE`) with "Show all N" (`grouping.test.ts`) |
| Tesler's law | The server generates the pairing code and checks the key; the page asks only for the email, the six digits or the key |
| Aesthetic-usability | One set of tokens for spacing, type and colour; no decorative effects |

## Gaps (not built)

These are recorded, not implemented, in this pass.

- Second factor, MFA, recovery codes, TOTP and WebAuthn are not built. There is no `/auth/challenge` route.
- `/reset-password` is not present.
- The web task transport is not built. `src/lib/task-transport.ts` reports that starting tasks from the website is not available yet.
- The provider-key save response shape is not confirmed against the backend. The site reads `lastFour` as optional.
- Session RPC grants: `supabase/migrations/20260902172411_account_session_authority.sql` grants the RPCs to `service_role` only, and the SECURITY DEFINER functions take `p_user_id` without an `auth.uid()` check. The site calls them with the signed-in user's id. This is a backend risk to review.
- The Google redirect allow-list must include `/auth/callback`. This is configured outside the repo.
- Security headers and the canonical redirect are not in the repo.
- `ocade-intelligence-service` is absent from the repo.
- Twelve RPC names used by the backend have no migration in this repo.
