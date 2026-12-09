import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { LoadingState, useLoadingStage } from "../components/Loading";
import { COMPANION_DOWNLOAD_URL } from "../lib/companion";
import { DEVICE_COLUMNS, type JarvisDevice } from "../lib/contracts";
import { edgeTargetFrom, EdgeError } from "../lib/edge";
import { startDevicePairing, type PairingCode } from "../lib/edge-api";
import { firstGroup } from "../lib/grouping";
import { isOnSiteOrigin, SITE_ORIGIN } from "../lib/origin";
import { supabase, supabaseConfig } from "../lib/supabase";

function describePairingFailure(err: unknown): string {
  if (err instanceof EdgeError && err.code === "authentication_required") {
    return "Your session has ended. Sign in again to get a pairing code.";
  }
  return "We could not create a pairing code. Check your connection, then try again.";
}

function formatCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export function ConnectComputer() {
  const { session } = useAuth();
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<JarvisDevice[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const onSiteOrigin = isOnSiteOrigin(window.location.origin);
  const devicesStage = useLoadingStage(devices === null);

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
          setError("We could not load your computers. Refresh the list to try again.");
          setDevices([]);
          return;
        }
        setDevices((data ?? []) as unknown as JarvisDevice[]);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // The code stops working at its expiry; flip the page to "get a new code" at that moment.
  useEffect(() => {
    if (!pairing) return;
    const remaining = pairing.expiresAt.getTime() - Date.now();
    setExpired(remaining <= 0);
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setExpired(true), remaining);
    return () => window.clearTimeout(timer);
  }, [pairing]);

  async function getCode() {
    if (!supabaseConfig || !session) return;
    setBusy(true);
    setError(null);
    try {
      setPairing(await startDevicePairing(edgeTargetFrom(supabaseConfig), session.access_token));
    } catch (err) {
      setPairing(null);
      setError(describePairingFailure(err));
    } finally {
      setBusy(false);
    }
  }

  const deviceRows = devices ?? [];
  const visibleDevices = firstGroup(deviceRows, showAll);

  return (
    <section className="stack-wide">
      <h1>Connect your computer</h1>
      <ol className="steps">
        <li>
          <a href={COMPANION_DOWNLOAD_URL} download>
            Download the OCADE companion
          </a>{" "}
          and install it on the computer you want to use.
        </li>
        <li>Get a pairing code below.</li>
        <li>Enter the code in the companion on that computer.</li>
      </ol>

      {!onSiteOrigin ? (
        <p role="alert" className="notice">
          Pairing codes can only be created from {SITE_ORIGIN}. Open OCADE there to continue.
        </p>
      ) : (
        <section className="stack" aria-labelledby="code-heading">
          <h2 id="code-heading">Pairing code</h2>
          {pairing && !expired ? (
            <>
              <p className="code">{formatCode(pairing.code)}</p>
              <p className="hint">
                Enter it in the companion before {pairing.expiresAt.toLocaleTimeString()}. A code works once.
              </p>
            </>
          ) : pairing && expired ? (
            <p role="status">This code has expired. Get a new code to pair a computer.</p>
          ) : (
            <p className="hint">Get a code, then enter it in the companion on your computer.</p>
          )}
          <div className="actions">
            <button type="button" className="button primary" onClick={getCode} disabled={busy}>
              {pairing && !expired ? "Get a new code" : "Get a pairing code"}
            </button>
          </div>
        </section>
      )}

      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}

      <section aria-labelledby="devices-heading">
        <h2 id="devices-heading">Your computers</h2>
        <LoadingState stage={devicesStage} label="Loading computers..." />
        {devices !== null && deviceRows.length === 0 ? (
          <p className="empty">
            No computers yet. Get a pairing code above, then enter it in the companion on the computer you want to use.
          </p>
        ) : null}
        {deviceRows.length > 0 ? (
          <>
            <ul className="device-list">
              {visibleDevices.map((device) => (
                <li key={device.id}>
                  <strong>{device.name}</strong> ({device.platform})
                  {device.last_seen_at ? `, last seen ${new Date(device.last_seen_at).toLocaleString()}` : ""}
                </li>
              ))}
            </ul>
            {!showAll && deviceRows.length > visibleDevices.length ? (
              <div>
                <button type="button" className="button" onClick={() => setShowAll(true)}>
                  Show all {deviceRows.length} computers
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        <div>
          <button type="button" className="button" onClick={() => setReloadKey((key) => key + 1)}>
            Refresh list
          </button>
        </div>
      </section>
    </section>
  );
}
