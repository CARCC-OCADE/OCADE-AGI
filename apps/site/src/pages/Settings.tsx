import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthProvider";
import { Dialog } from "../components/Dialog";
import type { ProviderKeyStatus } from "../lib/contracts";
import { edgeTargetFrom, EdgeError } from "../lib/edge";
import {
  isProviderKeyFormat,
  loadProviderKeyStatus,
  revokeProviderKey,
  saveProviderKey,
} from "../lib/edge-api";
import { formatLastFour } from "../lib/key-mask";
import { isOnSiteOrigin, SITE_ORIGIN } from "../lib/origin";
import { supabaseConfig } from "../lib/supabase";

type ModelSource = "managed" | "byok";

interface Failure {
  /** Stable code support can quote. It is shown, but the message is what the user acts on. */
  code: string;
  message: string;
}

const KEY_INCOMPLETE = "That is not a complete key. Paste the full key from your provider.";

const PROVIDER_REJECTED: Failure = {
  code: "BYOK_KEY_REJECTED",
  message:
    "The provider did not accept this key, so nothing was saved. Check that the whole key is copied and still active in the provider's console, then paste it again.",
};

const PROVIDER_QUOTA: Failure = {
  code: "BYOK_PROVIDER_QUOTA",
  message:
    "The provider reports no quota left for this key, so nothing was saved. Add quota or wait for it to reset in the provider's console, then paste the key again.",
};

const PROVIDER_UNAVAILABLE: Failure = {
  code: "BYOK_PROVIDER_UNAVAILABLE",
  message:
    "The provider could not be reached, so nothing was saved. This is not a problem with the key: try again in a few minutes.",
};

/**
 * Server `error` values from ocade-provider-keys. The backend has used two code families: the
 * provider_* names and the BYOK_* names. Both map to the same three messages, and dispatch is by
 * code, never by HTTP status (BYOK_KEY_REJECTED arrives as 401, which is also the access-gate status).
 * A Map, not an object literal, so a code such as "constructor" cannot reach an inherited property.
 */
const SAVE_FAILURES: ReadonlyMap<string, Failure> = new Map([
  ["provider_refused", PROVIDER_REJECTED],
  ["BYOK_KEY_REJECTED", PROVIDER_REJECTED],
  ["provider_quota", PROVIDER_QUOTA],
  ["BYOK_PROVIDER_QUOTA", PROVIDER_QUOTA],
  ["provider_unavailable", PROVIDER_UNAVAILABLE],
  ["BYOK_PROVIDER_UNAVAILABLE", PROVIDER_UNAVAILABLE],
]);

/**
 * The server answers 401 to any account outside its access gate, not only to an expired session,
 * so the copy must not assume the session ended.
 */
const ACCESS_UNCONFIRMED: Failure = {
  code: "BYOK_ACCESS_UNCONFIRMED",
  message:
    "We could not confirm access to provider keys for this account, so nothing was saved. Sign out and back in; if it keeps happening, copy the error details for support.",
};

const SAVE_FALLBACK: Failure = {
  code: "BYOK_SAVE_FAILED",
  message: "We could not save your key. Check your connection, then paste the key again and retry.",
};

const REVOKE_FAILURE: Failure = {
  code: "BYOK_REVOKE_FAILED",
  message: "We could not remove the key. It is still saved. Check your connection, then try again.",
};

const STATUS_FAILURE: Failure = {
  code: "BYOK_STATUS_UNAVAILABLE",
  message: "We could not check for a saved key, so saving is turned off for now. Check your connection, then try again.",
};

function saveFailure(err: unknown): Failure {
  if (!(err instanceof EdgeError)) return SAVE_FALLBACK;
  if (err.code === "authentication_required") return ACCESS_UNCONFIRMED;
  return SAVE_FAILURES.get(err.code) ?? SAVE_FALLBACK;
}

type StatusState = "loading" | "ready" | "not_enabled" | "unavailable";

/** Ordinary accounts are outside the access gate: that is a state to explain, not an error to report. */
function isNotEnabled(err: unknown): boolean {
  return err instanceof EdgeError && err.code === "feature_not_enabled";
}

function statusFailure(err: unknown): Failure {
  return err instanceof EdgeError && err.code === "authentication_required" ? ACCESS_UNCONFIRMED : STATUS_FAILURE;
}

/** Copies a support reference only: the code, the route and the time. Never the key. */
function copyDetails(failure: Failure) {
  const details = JSON.stringify({
    code: failure.code,
    route: window.location.pathname,
    timestamp: new Date().toISOString(),
  });
  navigator.clipboard?.writeText(details).catch(() => undefined);
}

export function Settings() {
  const { session } = useAuth();
  const [source, setSource] = useState<ModelSource>("managed");
  // The key lives only in the DOM input, read at submit. It is never copied into React state.
  const keyRef = useRef<HTMLInputElement>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [status, setStatus] = useState<ProviderKeyStatus | null>(null);
  const [statusState, setStatusState] = useState<StatusState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [saveDone, setSaveDone] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const onSiteOrigin = isOnSiteOrigin(window.location.origin);
  const accessToken = session?.access_token ?? null;

  useEffect(() => {
    if (!supabaseConfig || !accessToken || !onSiteOrigin) return;
    let cancelled = false;
    setStatusState("loading");
    setFailure(null);
    loadProviderKeyStatus(edgeTargetFrom(supabaseConfig), accessToken)
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setStatusState("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isNotEnabled(err)) {
          setStatusState("not_enabled");
          return;
        }
        setStatusState("unavailable");
        setFailure(statusFailure(err));
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, onSiteOrigin, attempt]);

  function checkKey() {
    const key = (keyRef.current?.value ?? "").trim();
    setKeyError(key !== "" && !isProviderKeyFormat(key) ? KEY_INCOMPLETE : null);
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = keyRef.current;
    const key = (field?.value ?? "").trim();
    if (!supabaseConfig || !accessToken || !onSiteOrigin || statusState !== "ready") return;
    if (!isProviderKeyFormat(key)) {
      setKeyError(KEY_INCOMPLETE);
      return;
    }
    // Clear the field before the request, so the key is never left on the page after submit.
    if (field) field.value = "";
    setBusy(true);
    setFailure(null);
    setSaveDone(false);
    try {
      setStatus(await saveProviderKey(edgeTargetFrom(supabaseConfig), accessToken, key));
      setSaveDone(true);
    } catch (err) {
      setFailure(saveFailure(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    if (!supabaseConfig || !accessToken || !onSiteOrigin) return;
    setBusy(true);
    setFailure(null);
    try {
      setStatus(await revokeProviderKey(edgeTargetFrom(supabaseConfig), accessToken));
      setSaveDone(false);
    } catch {
      setFailure(REVOKE_FAILURE);
    } finally {
      setRemoveOpen(false);
      setBusy(false);
    }
  }

  return (
    <section className="stack-wide">
      <h1>Settings</h1>

      <fieldset className="choice-group">
        <legend>Model access</legend>
        <label>
          <input
            type="radio"
            name="modelSource"
            value="managed"
            checked={source === "managed"}
            onChange={() => setSource("managed")}
          />
          OCADE Managed (default)
        </label>
        <label>
          <input
            type="radio"
            name="modelSource"
            value="byok"
            checked={source === "byok"}
            onChange={() => setSource("byok")}
          />
          Bring your own key
        </label>
      </fieldset>

      {source === "managed" ? (
        <p>OCADE Managed uses models included with your plan. No key is needed.</p>
      ) : !onSiteOrigin ? (
        <p role="alert" className="notice">
          Provider keys can only be saved from {SITE_ORIGIN}. Open OCADE there to add a key.
        </p>
      ) : statusState === "not_enabled" ? (
        <p role="status" className="notice">
          Bringing your own key is not enabled for your account yet. OCADE Managed keeps working with no key needed.
        </p>
      ) : (
        <>
          {status?.configured && !saveDone ? (
            <p>{status.lastFour ? `A key is saved, ending ${formatLastFour(status.lastFour)}.` : "A key is saved."}</p>
          ) : null}
          <form onSubmit={saveKey} className="stack" noValidate>
            <label htmlFor="byok-key">Provider API key</label>
            <input
              ref={keyRef}
              id="byok-key"
              name="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                if (keyError && isProviderKeyFormat(e.currentTarget.value.trim())) setKeyError(null);
              }}
              onBlur={checkKey}
              aria-invalid={keyError ? true : undefined}
              aria-describedby={keyError ? "byok-key-error" : "byok-hint"}
            />
            {keyError ? (
              <p id="byok-key-error" className="field-error">
                {keyError}
              </p>
            ) : null}
            <p id="byok-hint" className="hint">
              Stored by the server. This page shows only the last four characters afterwards.
            </p>
            <button type="submit" className="button primary" disabled={busy || statusState !== "ready"}>
              Save key
            </button>

            {saveDone && status?.configured ? (
              <p role="status">
                {status.lastFour ? `Key saved, ending ${formatLastFour(status.lastFour)}.` : "Key saved."}
              </p>
            ) : null}
          </form>

          {statusState === "unavailable" ? (
            <div className="actions">
              <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            </div>
          ) : null}

          {status?.configured ? (
            <div className="actions">
              <button type="button" className="button danger-button" onClick={() => setRemoveOpen(true)} disabled={busy}>
                Remove key
              </button>
            </div>
          ) : null}

          <Dialog open={removeOpen} title="Remove this provider key?" onClose={() => setRemoveOpen(false)}>
            <p>OCADE stops using this key. You can save a new key at any time.</p>
            <div className="actions">
              <button type="button" className="button danger-button" onClick={() => void removeKey()} disabled={busy}>
                Remove key
              </button>
              <button type="button" className="button" onClick={() => setRemoveOpen(false)}>
                Cancel
              </button>
            </div>
          </Dialog>
        </>
      )}

      {failure ? (
        <div role="alert" className="notice">
          <p>{failure.message}</p>
          <p className="hint">Reference code: {failure.code}</p>
          <button type="button" className="button" onClick={() => copyDetails(failure)}>
            Copy error details
          </button>
        </div>
      ) : null}
    </section>
  );
}
