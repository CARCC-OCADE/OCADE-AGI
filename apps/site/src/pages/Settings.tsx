import { useState, type FormEvent } from "react";
import { FUNCTION_PROVIDER_KEYS, type ProviderKeyRequest, type ProviderKeyResponse } from "../lib/contracts";
import { formatLastFour } from "../lib/key-mask";
import { isOnSiteOrigin, SITE_ORIGIN } from "../lib/origin";
import { supabase } from "../lib/supabase";

type ModelSource = "managed" | "byok";

/** Same rule as the live handler: a provider key is 20 to 256 URL-safe characters. */
const KEY_FORMAT = /^[A-Za-z0-9_-]{20,256}$/;

export function Settings() {
  const [source, setSource] = useState<ModelSource>("managed");
  const [apiKey, setApiKey] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [saved, setSaved] = useState<ProviderKeyResponse | null>(null);
  const [saveDone, setSaveDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onSiteOrigin = isOnSiteOrigin(window.location.origin);

  function checkKey() {
    const key = apiKey.trim();
    setKeyError(key !== "" && !KEY_FORMAT.test(key) ? "That is not a complete key. Paste the full key from your provider." : null);
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = apiKey.trim();
    if (!supabase || !onSiteOrigin) return;
    if (!KEY_FORMAT.test(key)) {
      setKeyError("That is not a complete key. Paste the full key from your provider.");
      return;
    }
    // Clear the field before the request: the key is not kept in component state after it is sent.
    setApiKey("");
    setBusy(true);
    setError(null);
    setSaveDone(false);
    const body: ProviderKeyRequest = { key };
    const { data, error: invokeError } = await supabase.functions.invoke<ProviderKeyResponse>(FUNCTION_PROVIDER_KEYS, {
      body,
    });
    setBusy(false);
    if (invokeError) {
      setError("Your key was not saved. Check your connection, then paste the key again and retry.");
      return;
    }
    setSaved(data ?? null);
    setSaveDone(true);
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
      ) : (
        <form onSubmit={saveKey} className="stack" noValidate>
          <label htmlFor="byok-key">Provider API key</label>
          <input
            id="byok-key"
            name="key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              if (keyError && KEY_FORMAT.test(e.target.value.trim())) setKeyError(null);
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
          <button type="submit" className="button primary" disabled={busy}>
            Save key
          </button>

          {saveDone ? (
            <p role="status">
              {saved?.lastFour ? `Key saved, ending ${formatLastFour(saved.lastFour)}.` : "Key saved."}
            </p>
          ) : null}
        </form>
      )}

      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}
    </section>
  );
}
