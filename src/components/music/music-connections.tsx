import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, Plus, Server, X } from "@/components/icons/music-icons";
import {
  errorText,
  MusicConnectionRow,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from "@/components/music/music-connections/connection-row";
import { useT } from "@/lib/i18n";
import { loadConnections } from "@/lib/music/catalog";
import { hydrateMusicSourceConsent } from "@/lib/music/source-consent";
import {
  isJioSaavnEnabled,
  loadMusicSourceAddons,
  saveMusicSourceAddons,
  setJioSaavnEnabled,
  testAddonConnection,
  type MusicSourceAddon,
} from "@/lib/music/source-addons";
import type { MusicConnection, MusicConnectionKind } from "@/lib/music/types";

const GROUPS: Array<{ kind: MusicConnectionKind; label: string }> = [
  { kind: "local", label: "music.connections.local" },
  { kind: "streaming", label: "music.connections.streaming" },
  { kind: "server", label: "music.connections.server" },
  { kind: "scrobbler", label: "music.connections.scrobbler" },
  { kind: "catalog", label: "music.connections.catalog" },
];

export type MusicConnectionsStatus = "loading" | "ready" | "error";
type ConnectionsRequest = {
  focusId?: string;
  originLabel?: string | null;
  originText?: string | null;
};

type MusicConnectionsContextValue = {
  openConnections: (focusId?: string) => void;
  connections: MusicConnection[];
  status: MusicConnectionsStatus;
  error: string;
  connected: number;
  reload: () => void;
  apply: (next: MusicConnection) => void;
  request: ConnectionsRequest | null;
  closeConnections: () => void;
};

const MusicConnectionsContext = createContext<MusicConnectionsContextValue | null>(null);
let pendingConnection: string | null = null;
export function requestMusicConnection(focusId: string) {
  pendingConnection = focusId;
  window.dispatchEvent(new Event("harbor:music-connect"));
}

export function MusicConnectionsProvider({
  children,
  active = true,
  onOpenConnections,
}: {
  children: ReactNode;
  active?: boolean;
  onOpenConnections?: (focusId?: string) => void;
}) {
  const [request, setRequest] = useState<ConnectionsRequest | null>(null);
  const [connections, setConnections] = useState<MusicConnection[] | null>(null);
  const [error, setError] = useState("");
  const closeConnections = useCallback(() => setRequest(null), []);
  const generation = useRef(0);
  useEffect(() => {
    if (!active || onOpenConnections) {
      setRequest(null);
      return;
    }
    const consume = () => {
      if (pendingConnection) {
        setRequest({ focusId: pendingConnection });
        pendingConnection = null;
      }
    };
    consume();
    window.addEventListener("harbor:music-connect", consume);
    return () => window.removeEventListener("harbor:music-connect", consume);
  }, [active, onOpenConnections]);

  const reload = useCallback(() => {
    const run = ++generation.current;
    setError("");
    void Promise.all([loadConnections(), hydrateMusicSourceConsent()])
      .then(([next]) => {
        if (generation.current !== run) return;
        setConnections(Array.isArray(next) ? next : []);
      })
      .catch((reason) => {
        if (generation.current !== run) return;
        setError(errorText(reason));
      });
  }, []);

  useEffect(() => {
    if (!active) return;
    reload();
    return () => {
      generation.current += 1;
    };
  }, [active, reload]);

  const apply = useCallback((next: MusicConnection) => {
    setConnections((current) =>
      current ? current.map((item) => (item.id === next.id ? next : item)) : current,
    );
  }, []);

  const openConnections = useCallback(
    (focusId?: string) => {
      if (!active) return;
      if (onOpenConnections) {
        onOpenConnections(focusId);
        return;
      }
      const trigger = document.activeElement;
      setRequest({
        focusId,
        originLabel: trigger?.getAttribute("aria-label"),
        originText: trigger?.textContent,
      });
      reload();
    },
    [active, reload, onOpenConnections],
  );

  const value = useMemo<MusicConnectionsContextValue>(() => {
    const list = connections ?? [];
    return {
      openConnections,
      connections: list,
      status: error ? "error" : connections ? "ready" : "loading",
      error,
      connected: list.filter((item) => item.status === "connected" && !item.anonymous).length,
      reload,
      apply,
      request,
      closeConnections,
    };
  }, [apply, connections, error, openConnections, reload, request, closeConnections]);

  return (
    <MusicConnectionsContext.Provider value={value}>
      {children}
    </MusicConnectionsContext.Provider>
  );
}

export function useOptionalMusicConnections() {
  return useContext(MusicConnectionsContext);
}

export function useMusicConnections(): MusicConnectionsContextValue {
  const value = useContext(MusicConnectionsContext);
  if (!value) throw new Error("Music connections must be used inside its provider");
  return value;
}

export function MusicConnections({ focusId, onClose }: { focusId?: string; onClose?: () => void }) {
  const t = useT();
  const { connections, status, error, connected, reload, apply } = useMusicConnections();
  const [addons, setAddons] = useState<MusicSourceAddon[]>(loadMusicSourceAddons);
  const [jioSaavn, setJioSaavn] = useState<boolean>(isJioSaavnEnabled);
  const [addingAddon, setAddingAddon] = useState(false);
  const [addonName, setAddonName] = useState("");
  const [addonUrl, setAddonUrl] = useState("");
  const [addonLossless, setAddonLossless] = useState(true);
  const [probeStatus, setProbeStatus] = useState<Record<string, string>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (onClose || focusId) heading.current?.focus({ preventScroll: true });
  }, [focusId, onClose]);

  const updateAddons = (next: MusicSourceAddon[]) => {
    setAddons(next);
    saveMusicSourceAddons(next);
    reload();
  };

  const addCustomAddon = (event: React.FormEvent) => {
    event.preventDefault();
    const name = addonName.trim();
    const baseUrl = addonUrl.trim().replace(/\/+$/, "");
    if (!name || !/^https?:\/\//i.test(baseUrl)) return;
    const entry: MusicSourceAddon = {
      id: `${Date.now()}`,
      name,
      baseUrl,
      enabled: true,
      supportsLossless: addonLossless,
    };
    updateAddons([entry, ...addons]);
    setAddonName("");
    setAddonUrl("");
    setAddonLossless(true);
    setAddingAddon(false);
  };

  const runProbe = async (addon: MusicSourceAddon) => {
    setProbeStatus((prev) => ({ ...prev, [addon.id]: "Testing..." }));
    const res = await testAddonConnection(addon.baseUrl);
    setProbeStatus((prev) => ({
      ...prev,
      [addon.id]: res.ok ? `Healthy · ${res.latencyMs}ms` : "Unreachable",
    }));
  };

  const groups = GROUPS.map((group) => ({
    ...group,
    items: connections.filter((item) => item.kind === group.kind),
  })).filter((group) => group.items.length > 0);

  return (
    <section className="music-connections-page flex flex-col gap-6">
      {onClose && (
        <button
          type="button"
          data-music-inner-back
          onClick={onClose}
          className="flex w-fit items-center gap-2 text-sm text-ink-muted hover:text-ink"
        >
          <ChevronLeft size={17} />
          {t("music.watch.back")}
        </button>
      )}
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-edge-soft pb-6">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-subtle">
            {t("music.connections.subtitle")}
          </p>
          <h2
            ref={heading}
            tabIndex={-1}
            className="mt-1 text-3xl font-semibold text-ink outline-none"
          >
            {t(onClose ? "music.hero.startCta" : "music.tab.sources")}
          </h2>
          {status === "ready" && connections.length > 0 && (
            <p className="mt-1 text-[13px] text-ink-muted">
              {t("music.footer.sourceCount", { connected, total: connections.length })}
            </p>
          )}
        </div>
      </header>

      <div className="flex min-h-40 flex-col gap-7 pb-5">
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-ink">Custom Addon Servers</h3>
            <button
              type="button"
              onClick={() => setAddingAddon((v) => !v)}
              className={SECONDARY_BUTTON}
            >
              <Plus size={15} aria-hidden="true" />
              {addingAddon ? "Cancel" : "Add server"}
            </button>
          </div>
          {addingAddon && (
            <form
              onSubmit={addCustomAddon}
              className="mt-3 grid gap-3 rounded-lg border border-edge-soft bg-surface p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink-subtle">
                    Server Name
                  </span>
                  <input
                    type="text"
                    required
                    value={addonName}
                    onChange={(e) => setAddonName(e.currentTarget.value)}
                    placeholder="Lossless Streamer"
                    className="mt-1.5 h-10 w-full rounded-md border border-edge bg-canvas px-3 text-[13px] text-ink"
                  />
                </label>
                <label className="block">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-ink-subtle">
                    Endpoint URL
                  </span>
                  <input
                    type="url"
                    required
                    value={addonUrl}
                    onChange={(e) => setAddonUrl(e.currentTarget.value)}
                    placeholder="https://stream.example.com"
                    className="mt-1.5 h-10 w-full rounded-md border border-edge bg-canvas px-3 text-[13px] text-ink"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-[13px] text-ink-muted">
                  <input
                    type="checkbox"
                    checked={addonLossless}
                    onChange={(e) => setAddonLossless(e.currentTarget.checked)}
                  />
                  Supports FLAC / Lossless audio
                </label>
                <button type="submit" className={PRIMARY_BUTTON}>
                  Save server
                </button>
              </div>
            </form>
          )}
          <div className="mt-3 overflow-hidden rounded-lg bg-surface">
            {addons.length === 0 ? (
              <div className="flex items-center gap-3 px-5 py-4 text-[13px] text-ink-muted">
                <Server size={18} aria-hidden="true" />
                <span>
                  No custom addon servers configured. Add an HTTPS stream server for lossless
                  fallback.
                </span>
              </div>
            ) : (
              <ul>
                {addons.map((addon) => (
                  <li
                    key={addon.id}
                    className="flex flex-wrap items-center justify-between gap-4 border-b border-edge-soft px-5 py-4 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`size-2 shrink-0 rounded-full ${addon.enabled ? "bg-accent" : "bg-ink-subtle"}`}
                          aria-hidden="true"
                        />
                        <strong className="truncate text-[14px] font-semibold text-ink">
                          {addon.name}
                        </strong>
                        {addon.supportsLossless && (
                          <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                            FLAC
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[12px] text-ink-muted">
                        {addon.baseUrl}
                        {probeStatus[addon.id] ? ` · ${probeStatus[addon.id]}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void runProbe(addon)}
                        className={SECONDARY_BUTTON}
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateAddons(
                            addons.map((a) =>
                              a.id === addon.id ? { ...a, enabled: !a.enabled } : a,
                            ),
                          )
                        }
                        className={addon.enabled ? SECONDARY_BUTTON : PRIMARY_BUTTON}
                      >
                        {addon.enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${addon.name}`}
                        onClick={() => updateAddons(addons.filter((a) => a.id !== addon.id))}
                        className="grid size-9 place-items-center rounded-full text-ink-subtle hover:bg-elevated hover:text-danger"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center justify-between gap-4 border-t border-edge-soft px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`size-2 shrink-0 rounded-full ${jioSaavn ? "bg-accent" : "bg-ink-subtle"}`}
                    aria-hidden="true"
                  />
                  <strong className="text-[14px] font-semibold text-ink">JioSaavn</strong>
                  <span className="text-[11px] text-ink-muted">High-bitrate catalog</span>
                </div>
                <p className="mt-1 text-[12px] text-ink-muted">
                  Include JioSaavn metadata and stream resolution when available.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={jioSaavn}
                aria-label="JioSaavn"
                onClick={() => {
                  const next = !jioSaavn;
                  setJioSaavn(next);
                  setJioSaavnEnabled(next);
                }}
                className={jioSaavn ? SECONDARY_BUTTON : PRIMARY_BUTTON}
              >
                {jioSaavn ? "Enabled" : "Enable"}
              </button>
            </div>
          </div>
        </section>
        {status === "loading" && (
          <div className="grid gap-2 p-4" aria-label={t("music.loading")}>
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-16 animate-pulse rounded-md bg-elevated/45" />
            ))}
          </div>
        )}

        {status === "error" && (
          <div className="m-4 rounded-md border border-danger/30 bg-danger/5 p-4">
            <p className="text-[13px] leading-5 text-danger">{error}</p>
            <button type="button" onClick={reload} className={`mt-3 ${SECONDARY_BUTTON}`}>
              {t("common.retry")}
            </button>
          </div>
        )}

        {status === "ready" && connections.length === 0 && (
          <p className="px-5 py-8 text-[13px] text-ink-subtle">{t("music.connections.empty")}</p>
        )}

        {status !== "error" &&
          groups.map((group) => (
            <section key={group.kind}>
              <h3 className="text-lg font-semibold text-ink">{t(group.label)}</h3>
              <ul className="mt-3 overflow-hidden rounded-lg bg-surface">
                {group.items.map((item) => (
                  <MusicConnectionRow
                    key={item.id}
                    connection={item}
                    defaultOpen={item.id === focusId}
                    onChange={apply}
                    onRefresh={reload}
                  />
                ))}
              </ul>
            </section>
          ))}
      </div>
    </section>
  );
}
