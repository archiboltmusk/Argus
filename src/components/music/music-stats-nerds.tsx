import { useState } from "react";
import { musicTrackQuality } from "@/lib/music/quality";
import type { MusicTrack } from "@/lib/music/types";

export interface MusicNerdsPolicy {
  crossfadeSec: number;
  skipSilence: boolean;
  usbBitPerfect: boolean;
  scrobbleLastFm: boolean;
  scrobbleListenBrainz: boolean;
}

export function MusicStatsNerds({
  track,
  outputDevice = "CoreAudio · Default",
  initialPolicy,
  onPolicyChange,
}: {
  track: MusicTrack;
  outputDevice?: string;
  initialPolicy?: Partial<MusicNerdsPolicy>;
  onPolicyChange?: (policy: MusicNerdsPolicy) => void;
}) {
  const quality = musicTrackQuality(track);
  const [policy, setPolicy] = useState<MusicNerdsPolicy>({
    crossfadeSec: initialPolicy?.crossfadeSec ?? 0,
    skipSilence: initialPolicy?.skipSilence ?? false,
    usbBitPerfect: initialPolicy?.usbBitPerfect ?? true,
    scrobbleLastFm: initialPolicy?.scrobbleLastFm ?? false,
    scrobbleListenBrainz: initialPolicy?.scrobbleListenBrainz ?? false,
  });

  const update = (patch: Partial<MusicNerdsPolicy>) => {
    const next = { ...policy, ...patch };
    setPolicy(next);
    onPolicyChange?.(next);
  };

  return (
    <section
      style={{
        background: "#0D0E14",
        border: "1px solid rgba(255,255,255,0.14)",
        borderRadius: 16,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        color: "#F4F4F6",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 13, letterSpacing: "0.04em" }}>STATS FOR NERDS</strong>
        <span style={{ fontSize: 12, color: "#7C6AEF", fontWeight: 600 }}>
          {quality?.label ?? "Lossless Deck"}
        </span>
      </div>

      <div style={{ fontSize: 12, color: "#9CA3AF", display: "grid", gap: 4 }}>
        <div>Signal: {quality?.detail ?? "Unknown stream"}</div>
        <div>Output: {outputDevice}</div>
      </div>

      <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12, alignItems: "center" }}>
        <span>Crossfade ({policy.crossfadeSec}s)</span>
        <input
          type="range"
          min={0}
          max={12}
          step={1}
          value={policy.crossfadeSec}
          onChange={(e) => update({ crossfadeSec: Number(e.target.value) })}
        />
      </label>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {(
          [
            ["skipSilence", "Skip Silence"],
            ["usbBitPerfect", "USB Bit-Perfect"],
            ["scrobbleLastFm", "Last.fm"],
            ["scrobbleListenBrainz", "ListenBrainz"],
          ] as const
        ).map(([key, label]) => {
          const active = policy[key];
          return (
            <button
              key={key}
              type="button"
              onClick={() => update({ [key]: !active })}
              style={{
                padding: "5px 10px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
                border: `1px solid ${active ? "#7C6AEF" : "rgba(255,255,255,0.16)"}`,
                background: active ? "rgba(124,106,239,0.22)" : "#151722",
                color: active ? "#FFFFFF" : "#9CA3AF",
              }}
            >
              {label}: {active ? "On" : "Off"}
            </button>
          );
        })}
      </div>
    </section>
  );
}
