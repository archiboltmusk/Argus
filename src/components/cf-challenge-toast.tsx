import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

interface CfChallengeEvent {
  host: string;
  url: string;
  status: number;
}

export function CfChallengeToast() {
  const [challenge, setChallenge] = useState<CfChallengeEvent | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<CfChallengeEvent>("argus:cf-challenge", (event) => {
      if (!active || !event.payload?.host) return;
      setChallenge(event.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (!challenge) return null;

  const dismiss = () => setChallenge(null);

  const skip24h = async () => {
    try {
      await invoke("cf_mute_host", { host: challenge.host, hours: 24 });
    } catch {
      /* ignore */
    }
    setChallenge(null);
  };

  const verifyNow = async () => {
    setBusy(true);
    try {
      await invoke("cf_verify_host", { url: challenge.url });
    } catch {
      /* dismissed or timed out */
    } finally {
      setBusy(false);
      setChallenge(null);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[9999] flex max-w-sm flex-col gap-2 rounded-xl border border-white/15 bg-neutral-950/95 p-3.5 text-sm text-neutral-100 shadow-2xl backdrop-blur"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">Source needs verification</div>
          <div className="truncate text-xs text-neutral-400">{challenge.host}</div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="rounded px-1.5 py-0.5 text-xs text-neutral-400 hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void verifyNow()}
          className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
        >
          {busy ? "Opening…" : "Verify"}
        </button>
        <button
          type="button"
          onClick={() => void skip24h()}
          className="rounded-md border border-white/15 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/10"
        >
          Skip 24h
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="ml-auto text-xs text-neutral-400 hover:text-white"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
