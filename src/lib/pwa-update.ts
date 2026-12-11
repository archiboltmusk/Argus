export type PwaUpdateState = {
  updateReady: boolean;
  applyUpdate: () => void;
};

let waitingWorker: ServiceWorker | null = null;
const listeners = new Set<(state: PwaUpdateState) => void>();

function notify(): void {
  const snapshot: PwaUpdateState = {
    updateReady: waitingWorker !== null,
    applyUpdate: () => {
      if (!waitingWorker) return;
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    },
  };
  for (const listener of listeners) listener(snapshot);
}

export function subscribePwaUpdate(listener: (state: PwaUpdateState) => void): () => void {
  listeners.add(listener);
  listener({
    updateReady: waitingWorker !== null,
    applyUpdate: () => waitingWorker?.postMessage({ type: "SKIP_WAITING" }),
  });
  return () => listeners.delete(listener);
}

export async function registerArgusServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js");
    if (reg.waiting) {
      waitingWorker = reg.waiting;
      notify();
    }
    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          waitingWorker = installing;
          notify();
        }
      });
    });
  } catch {
    /* ignore unsupported environments */
  }
}
