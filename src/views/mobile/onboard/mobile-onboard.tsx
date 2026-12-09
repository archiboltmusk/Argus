import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { eyeBuilt } from "./setup-eye";
import { SetupArgus, type ArgusSession } from "./setup-argus";
import { SetupRecovery } from "./setup-recovery";
import {
  SetupConnecting,
  SetupDone,
  SetupExpired,
  SetupIdleHost,
  SetupNoToken,
  SetupUnreachable,
} from "./setup-states";
import { SetupStremio } from "./setup-stremio";
import { SetupTmdb } from "./setup-tmdb";
import { StandaloneOnboard } from "./standalone-onboard";
import { STEP_ORDER, clearSetupToken, setupToken, type SetupStepId } from "./setup-wire";
import type { SetupChrome } from "./setup-shell";
import { useSetupLink } from "./use-setup-link";
import { isIOS, isIPadOS } from "@/lib/platform";

type Pending = { code: string; session: ArgusSession };

export function MobileOnboard({ onExit }: { onExit: () => void }) {
  const token = useMemo(() => setupToken(), []);

  // Strips ?setup= as well as closing the page. Without it a reload re-enters
  // setup against a code the TV has already retired, with nothing on screen
  // that can get the user to the remote they were promised.
  const leave = useCallback(() => {
    clearSetupToken();
    onExit();
  }, [onExit]);

  if (!token) {
    if (isIOS() || isIPadOS()) {
      return <StandaloneOnboard onComplete={leave} />;
    }
    return (
      <SetupNoToken
        chrome={{ status: "unreachable", stepIndex: 0, stepCount: 0, built: 0 }}
        onExit={leave}
      />
    );
  }
  return <OnboardFlow token={token} onExit={leave} />;
}

function OnboardFlow({ token, onExit }: { token: string; onExit: () => void }) {
  const link = useSetupLink(token);
  const [passed, setPassed] = useState<SetupStepId[]>([]);
  const [recovery, setRecovery] = useState<Pending | null>(null);

  const abandonRef = useRef(link.abandon);
  abandonRef.current = link.abandon;
  useEffect(() => {
    const bye = () => abandonRef.current();
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  const leave = useCallback(() => {
    abandonRef.current();
    onExit();
  }, [onExit]);

  const lockedQueue = useRef<SetupStepId[] | null>(null);
  const pending = link.offer?.pending;
  if (!lockedQueue.current && pending) {
    lockedQueue.current = STEP_ORDER.filter((s) => pending.includes(s));
  }
  const queue = lockedQueue.current ?? [];

  const active = queue.find((s) => !passed.includes(s)) ?? null;
  const stepCount = queue.length;
  const stepIndex = active ? queue.indexOf(active) : Math.max(stepCount - 1, 0);

  const landed = queue.filter((s) => link.deliveryOf(s) === "confirmed").length;
  const chrome: SetupChrome = {
    status: link.status,
    idleHost: link.idleHost,
    stepIndex,
    stepCount,
    built: eyeBuilt(landed, stepCount),
  };

  const pass = (step: SetupStepId) =>
    setPassed((prev) => (prev.includes(step) ? prev : [...prev, step]));

  const finished = queue.length > 0 && active === null;

  if (link.status === "unreachable" && !link.armed) {
    return <SetupUnreachable chrome={chrome} onRetry={link.reconnect} onExit={leave} />;
  }
  if (link.expired && !finished) return <SetupExpired chrome={chrome} onExit={leave} />;
  if (!link.armed) {
    return link.idleHost ? (
      <SetupIdleHost chrome={chrome} onRetry={link.reconnect} onExit={leave} />
    ) : (
      <SetupConnecting chrome={chrome} />
    );
  }

  if (recovery) {
    return (
      <SetupRecovery
        chrome={chrome}
        code={recovery.code}
        onContinue={() => {
          link.deliver({
            step: "argus",
            session: recovery.session.session,
            handle: recovery.session.handle,
            refresh: recovery.session.refresh,
          });
          setRecovery(null);
        }}
      />
    );
  }

  if (active === "tmdb") {
    return (
      <SetupTmdb
        chrome={chrome}
        delivery={link.deliveryOf("tmdb")}
        reject={link.rejectOf("tmdb")}
        onDeliver={(key) => link.deliver({ step: "tmdb", key })}
        onRetry={() => link.resetDelivery("tmdb")}
        onSkip={() => pass("tmdb")}
        onContinue={() => pass("tmdb")}
      />
    );
  }

  if (active === "stremio") {
    return (
      <SetupStremio
        chrome={chrome}
        delivery={link.deliveryOf("stremio")}
        reject={link.rejectOf("stremio")}
        onDeliver={(authKey) => link.deliver({ step: "stremio", authKey })}
        onRetry={() => link.resetDelivery("stremio")}
        onSkip={() => pass("stremio")}
        onContinue={() => pass("stremio")}
      />
    );
  }

  if (active === "argus") {
    return (
      <SetupArgus
        chrome={chrome}
        delivery={link.deliveryOf("argus")}
        reject={link.rejectOf("argus")}
        onDeliver={(s) =>
          link.deliver({
            step: "argus",
            session: s.session,
            handle: s.handle,
            refresh: s.refresh,
          })
        }
        onRecovery={(code, session) => setRecovery({ code, session })}
        onRetry={() => link.resetDelivery("argus")}
        onSkip={() => pass("argus")}
        onContinue={() => pass("argus")}
      />
    );
  }

  return <SetupDone chrome={chrome} done={link.offer?.done ?? []} onExit={leave} />;
}
