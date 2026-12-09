import { useEffect, useState, type FormEvent } from "react";
import { companionDownload } from "../lib/companion";
import {
  DEVICE_COLUMNS,
  FUNCTION_DEVICE_PAIR,
  type DevicePairRequest,
  type DevicePairResponse,
  type JarvisDevice,
} from "../lib/contracts";
import { describeFunctionFailure } from "../lib/function-errors";
import { normalizePairCode } from "../lib/pair-code";
import { supabase } from "../lib/supabase";

export function ConnectComputer() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<JarvisDevice[] | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    // RLS limits this to the signed-in user's rows; the page never filters by owner itself.
    supabase
      .from("jarvis_devices")
      .select(DEVICE_COLUMNS)
      .order("last_seen_at", { ascending: false })
      .then(({ data, error: queryError }) => {
        if (cancelled) return;
        if (queryError) {
          setError(`Could not load your computers. ${queryError.message}`);
          setDevices([]);
          return;
        }
        setDevices((data ?? []) as unknown as JarvisDevice[]);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  async function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const normalized = normalizePairCode(code);
    if (!normalized) {
      setError("Enter the six-digit code shown by OCADE on your computer. Spaces and dashes are fine.");
      setStatus(null);
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    const body: DevicePairRequest = { code: normalized };
    const { data, error: invokeError } = await supabase.functions.invoke<DevicePairResponse>(FUNCTION_DEVICE_PAIR, {
      body,
    });
    setBusy(false);
    setCode("");
    if (invokeError) {
      setError(describeFunctionFailure("Pairing", FUNCTION_DEVICE_PAIR, invokeError));
      return;
    }
    if (!data?.device) {
      setError("Pairing failed. The server did not return a computer. Nothing was changed.");
      return;
    }
    setStatus(`Paired ${data.device.name}.`);
    setReloadKey((key) => key + 1);
  }

  return (
    <section className="stack-wide">
      <h1>Connect your computer</h1>
      <ol className="steps">
        <li>
          <a href={companionDownload.url} download>
            Download the OCADE companion
          </a>{" "}
          and install it on the computer you want to use.
          {companionDownload.published ? null : (
            <span className="hint"> The installer is not published yet, so this link may not work.</span>
          )}
        </li>
        <li>Open the companion. It shows a six-digit pairing code.</li>
        <li>Enter that code below.</li>
      </ol>

      <form onSubmit={pair} className="stack">
        <label htmlFor="pair-code">Six-digit pairing code</label>
        <input
          id="pair-code"
          name="pairCode"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-describedby="pair-code-hint"
        />
        <p id="pair-code-hint" className="hint">
          Six digits. Spaces and dashes are ignored.
        </p>
        <button type="submit" className="button primary" disabled={busy}>
          Pair computer
        </button>
      </form>

      {status ? <p role="status">{status}</p> : null}
      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}

      <section aria-labelledby="devices-heading">
        <h2 id="devices-heading">Your computers</h2>
        {devices === null ? (
          <p role="status">Loading computers...</p>
        ) : devices.length === 0 ? (
          <p>No computers yet. Pair one with the code above.</p>
        ) : (
          <ul className="device-list">
            {devices.map((device) => (
              <li key={device.id}>
                <strong>{device.name}</strong> ({device.platform}), {device.status}
                {device.last_seen_at ? `, last seen ${new Date(device.last_seen_at).toLocaleString()}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
