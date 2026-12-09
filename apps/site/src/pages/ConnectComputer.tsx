import { useEffect, useState } from "react";
import { companionDownload } from "../lib/companion";
import {
  DEVICE_COLUMNS,
  FUNCTION_DEVICE_PAIR,
  RPC_ISSUE_PAIRING_CODE,
  type DevicePairRequest,
  type DevicePairResponse,
  type JarvisDevice,
} from "../lib/contracts";
import { describeFunctionFailure, describePairingCodeFailure } from "../lib/function-errors";
import { supabase } from "../lib/supabase";

const PAIRING_CODE = /^\d{6}$/;

export function ConnectComputer() {
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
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

  async function getCode() {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setStatus(null);

    // The website issues the code (contract: supabase/contracts/ocade-device-pair.md, "Issue").
    const { data: code, error: rpcError } = await supabase.rpc(RPC_ISSUE_PAIRING_CODE);
    if (rpcError) {
      setBusy(false);
      setError(describePairingCodeFailure(rpcError));
      return;
    }
    if (typeof code !== "string" || !PAIRING_CODE.test(code)) {
      setBusy(false);
      setError("Pairing failed. The server did not return a code. No code was issued.");
      return;
    }
    setIssuedCode(code);

    // Browser mode: reserve the computer row for this code. The companion can still redeem the
    // code without this step, so a failure here does not invalidate the code.
    const body: DevicePairRequest = { code };
    const { data, error: invokeError } = await supabase.functions.invoke<DevicePairResponse>(FUNCTION_DEVICE_PAIR, {
      body,
    });
    setBusy(false);
    if (invokeError) {
      setError(
        `${describeFunctionFailure("Reserving the computer", FUNCTION_DEVICE_PAIR, invokeError)} The code still works in the companion.`,
      );
      return;
    }
    if (!data?.device) {
      setError("The server did not confirm the computer slot. The code still works in the companion.");
      return;
    }
    setStatus(`Reserved "${data.device.name}". It shows as paired once the companion uses the code.`);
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
        <li>Get a pairing code below. OCADE shows a six-digit code.</li>
        <li>Enter that code in the companion on your computer within 10 minutes.</li>
      </ol>

      <div className="stack">
        <button type="button" className="button primary" onClick={getCode} disabled={busy || !supabase}>
          Get pairing code
        </button>
        {issuedCode ? (
          <section aria-labelledby="code-heading">
            <h2 id="code-heading">Your pairing code</h2>
            <p className="pair-code">{issuedCode}</p>
            <p className="hint">
              Enter it in the companion on your computer. It works once and expires in 10 minutes. Getting a new code
              replaces this one.
            </p>
          </section>
        ) : null}
      </div>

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
          <p>No computers yet. Get a pairing code above to add one.</p>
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
