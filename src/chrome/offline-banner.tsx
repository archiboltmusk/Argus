import { useEffect, useRef, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import { useDownloads } from "@/lib/download/downloads-store";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OfflineBanner() {
  const online = useOnline();
  const { view, setView } = useView();
  const items = useDownloads();
  const t = useT();
  const routed = useRef(false);
  const hasSaved = items.some((d) => d.status === "done");

  useEffect(() => {
    if (routed.current) return;
    routed.current = true;
    if (!navigator.onLine && hasSaved) setView("downloads");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (online) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center">
      <div className="argus-glass-regular pointer-events-auto flex items-center gap-2.5 rounded-full py-2 ps-4 pe-2">
        <WifiOff size={14} strokeWidth={2.2} className="text-ink-subtle" />
        <span className="text-[12.5px] font-medium text-ink-muted">
          {hasSaved ? t("You're offline. Your downloads still play.") : t("You're offline")}
        </span>
        {hasSaved && view !== "downloads" ? (
          <button
            onClick={() => setView("downloads")}
            className="rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-canvas transition-opacity hover:opacity-90"
          >
            {t("nav.downloads")}
          </button>
        ) : (
          <span className="w-1.5" />
        )}
      </div>
    </div>
  );
}
