import { useState, type FormEvent } from "react";
import {
  FUNCTION_PROVIDER_KEYS,
  type ProviderKeyId,
  type ProviderKeyRequest,
  type ProviderKeyResponse,
} from "../lib/contracts";
import { describeFunctionFailure } from "../lib/function-errors";
import { formatLastFour } from "../lib/key-mask";
import { supabase } from "../lib/supabase";

type ModelSource = "managed" | "byok";

const PROVIDERS: ReadonlyArray<{ id: ProviderKeyId; label: string }> = [
  { id: "anthropic", label: "Anthropic" },
  { id: "openai", label: "OpenAI" },
  { id: "openrouter", label: "OpenRouter" },
];

const MIN_KEY_LENGTH = 8;

export function Settings() {
  const [source, setSource] = useState<ModelSource>("managed");
  const [provider, setProvider] = useState<ProviderKeyId>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const [saved, setSaved] = useState<ProviderKeyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const key = apiKey.trim();
    if (key.length < MIN_KEY_LENGTH) {
      setError("That key looks too short. Paste the full key from your provider.");
      return;
    }
    // Clear the field before the request: the key is not kept in component state after it is sent.
    setApiKey("");
    setBusy(true);
    setError(null);
    const body: ProviderKeyRequest = { provider, apiKey: key };
    const { data, error: invokeError } = await supabase.functions.invoke<ProviderKeyResponse>(
      FUNCTION_PROVIDER_KEYS,
      { body },
    );
    setBusy(false);
    if (invokeError) {
      setError(describeFunctionFailure("Saving the key", FUNCTION_PROVIDER_KEYS, invokeError));
      return;
    }
    if (!data) {
      setError("The key was not saved. No response from the server.");
      return;
    }
    setSaved(data);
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
      ) : (
        <form onSubmit={saveKey} className="stack">
          <label htmlFor="byok-provider">Provider</label>
          <select
            id="byok-provider"
            name="provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as ProviderKeyId)}
          >
            {PROVIDERS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>

          <label htmlFor="byok-key">API key</label>
          <input
            id="byok-key"
            name="apiKey"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            aria-describedby="byok-hint"
          />
          <p id="byok-hint" className="hint">
            Stored by the server. This page shows only the last four characters afterwards.
          </p>
          <button type="submit" className="button primary" disabled={busy}>
            Save key
          </button>

          {saved ? (
            <p role="status">
              Saved {saved.provider} key ending {formatLastFour(saved.lastFour)}.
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
