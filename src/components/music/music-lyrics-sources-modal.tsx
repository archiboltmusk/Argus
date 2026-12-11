import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "@/components/icons/music-icons";
import {
  LYRICS_PROVIDER_CATALOG,
  getCustomLyricsEndpoint,
  getEnabledLyricsProviders,
  getLyricsProviderOrder,
  getPaxSenixApiKey,
  getPreferSyllableTiming,
  setCustomLyricsEndpoint,
  setLyricsProviderEnabled,
  setLyricsProviderOrder,
  setNeteaseLyricsEnabled,
  setPaxSenixApiKey,
  setPreferSyllableTiming,
  useLyricsProviderVersion,
} from "@/lib/music/lyrics-provider-settings";
import { useNeteaseLyricsEnabled } from "@/lib/music/use-lyrics-provider-settings";
import "./music-lyrics-sources-modal.css";

const META_BY_NAME = new Map(LYRICS_PROVIDER_CATALOG.map((p) => [p.name, p]));

export function MusicLyricsSourcesModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useLyricsProviderVersion();
  const neteaseEnabled = useNeteaseLyricsEnabled();
  const order = getLyricsProviderOrder();
  const enabled = new Set(getEnabledLyricsProviders());
  const syllable = getPreferSyllableTiming();

  const [paxKey, setPaxKey] = useState(getPaxSenixApiKey);
  const [customEndpoint, setCustomEndpoint] = useState(getCustomLyricsEndpoint);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPaxKey(getPaxSenixApiKey());
    setCustomEndpoint(getCustomLyricsEndpoint());
    setError(null);
    setSaved(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const move = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= order.length) return;
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(nextIdx, 0, item);
    setLyricsProviderOrder(next);
  };

  return createPortal(
    <div
      className="bitchord-lyrics-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bitchord-lyrics-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bitchord-lyrics-modal-title"
      >
        <div className="bitchord-lyrics-modal-header">
          <h3 id="bitchord-lyrics-modal-title">Lyrics</h3>
          <button
            type="button"
            className="bitchord-lyrics-modal-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="bitchord-lyrics-modal-body">
          <div className="bitchord-lyrics-modal-subhead">
            <span>PROVIDERS</span>
            <p>Asked all at once; the first in this order with word-timed lyrics wins.</p>
          </div>

          <div className="bitchord-lyrics-provider-list">
            {order.map((name, index) => {
              const meta = META_BY_NAME.get(name);
              const isOn = enabled.has(name);
              return (
                <div key={name} className="bitchord-lyrics-provider-row">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isOn}
                    aria-label={`Toggle ${name}`}
                    className="bitchord-lyrics-provider-check"
                    data-checked={isOn ? "1" : undefined}
                    onClick={() => setLyricsProviderEnabled(name, !isOn)}
                  >
                    {isOn && <Check size={12} strokeWidth={3} />}
                  </button>
                  <div
                    className="bitchord-lyrics-provider-copy"
                    onClick={() => setLyricsProviderEnabled(name, !isOn)}
                  >
                    <strong>{name}</strong>
                    {meta?.description && <span>{meta.description}</span>}
                  </div>
                  <div className="bitchord-lyrics-provider-arrows">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                      aria-label={`Move ${name} up`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={index === order.length - 1}
                      onClick={() => move(index, 1)}
                      aria-label={`Move ${name} down`}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bitchord-lyrics-modal-subhead" style={{ marginTop: 18 }}>
            <span>OPTIONS &amp; CREDENTIALS</span>
          </div>

          <div className="bitchord-lyrics-modal-card">
            <div className="bitchord-lyrics-modal-toggle-row">
              <div>
                <strong>Prefer syllable-timed lyrics</strong>
                <span>Use word-by-word karaoke timing when available.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={syllable}
                className="bitchord-switch"
                data-on={syllable ? "1" : undefined}
                onClick={() => setPreferSyllableTiming(!syllable)}
              >
                <span className="bitchord-switch-thumb" />
              </button>
            </div>
            <div className="bitchord-lyrics-modal-toggle-row">
              <div>
                <strong>NetEase Cloud Music fallback</strong>
                <span>Search NetEase when primary providers have no synced lines.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={neteaseEnabled}
                className="bitchord-switch"
                data-on={neteaseEnabled ? "1" : undefined}
                onClick={() => setNeteaseLyricsEnabled(!neteaseEnabled)}
              >
                <span className="bitchord-switch-thumb" />
              </button>
            </div>
          </div>

          <div className="bitchord-lyrics-modal-card" style={{ marginTop: 12, padding: 14 }}>
            <label className="bitchord-lyrics-modal-field">
              <span>PaxSenix API key</span>
              <input
                type="password"
                value={paxKey}
                onChange={(e) => {
                  setPaxKey(e.target.value);
                  setSaved(false);
                }}
                placeholder="Optional Bearer token"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="bitchord-lyrics-modal-field" style={{ marginTop: 10 }}>
              <span>Custom HTTPS lyrics server</span>
              <input
                type="url"
                value={customEndpoint}
                onChange={(e) => {
                  setCustomEndpoint(e.target.value);
                  setError(null);
                  setSaved(false);
                }}
                placeholder="https://lyrics.example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            {error && (
              <p className="bitchord-lyrics-modal-error" role="alert">
                {error}
              </p>
            )}
            <div className="bitchord-lyrics-modal-actions">
              <button
                type="button"
                className="bitchord-pill-btn"
                onClick={() => {
                  setPaxKey("");
                  setCustomEndpoint("");
                  setPaxSenixApiKey("");
                  setCustomLyricsEndpoint("");
                  setError(null);
                  setSaved(true);
                }}
              >
                Clear
              </button>
              <button
                type="button"
                className="bitchord-pill-btn is-primary"
                onClick={() => {
                  setError(null);
                  try {
                    setCustomLyricsEndpoint(customEndpoint);
                    setPaxSenixApiKey(paxKey);
                    setSaved(true);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Invalid HTTPS URL");
                  }
                }}
              >
                {saved ? "Saved" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
