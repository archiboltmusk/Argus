import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SFX } from "@/lib/sfx";
import { playFocusAcousticPing } from "@/lib/projector/projector-afr";

interface ProjectorTestPatternProps {
  onClose: () => void;
}

type TestPatternMode = "grid" | "sharpness" | "color" | "uniformity";

const TEST_MODES: Array<{ id: TestPatternMode; label: string }> = [
  { id: "grid", label: "Focus & Keystone" },
  { id: "sharpness", label: "Corner Sharpness" },
  { id: "color", label: "Color & Skin" },
  { id: "uniformity", label: "Black / Grey" },
];

/**
 * 10-Foot Projector Calibration Suite.
 * Switch between Focus & Keystone Grid, Corner-to-Corner Text Sharpness,
 * Color & Skin-Tone Verification Bars, and Black/Grey Uniformity with Left/Right D-Pad.
 */
export function ProjectorTestPattern({ onClose }: ProjectorTestPatternProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [modeIndex, setModeIndex] = useState(0);
  const mode = TEST_MODES[modeIndex].id;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        SFX.click();
        setModeIndex((i) => (i + 1) % TEST_MODES.length);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        SFX.click();
        setModeIndex((i) => (i - 1 + TEST_MODES.length) % TEST_MODES.length);
        return;
      }
      if (e.key === "Escape" || e.key === "Backspace" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        SFX.close();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [onClose]);

  return createPortal(
    <div
      ref={containerRef}
      className="fixed inset-0 z-[9999] bg-black text-white flex flex-col items-center justify-center select-none overflow-hidden cursor-pointer"
      onClick={() => {
        SFX.close();
        onClose();
      }}
      tabIndex={0}
      autoFocus
      role="dialog"
      aria-label="Projector Calibration Pattern"
    >
      {mode === "grid" && (
        <>
          {/* Outer 16:9 Safe Area Border */}
          <div className="absolute inset-[3vh] border-2 border-cyan-400/80 pointer-events-none">
            <span className="absolute top-2 left-3 font-mono text-xs tracking-wider text-cyan-300">
              PROJECTOR 16:9 SAFE BOUNDARY
            </span>
            <span className="absolute top-2 right-3 font-mono text-xs tracking-wider text-cyan-300">
              FOCUS &amp; KEYSTONE ALIGNMENT
            </span>
            <span className="absolute bottom-2 left-3 font-mono text-xs text-cyan-400/80">
              LEFT/RIGHT: SWITCH PATTERN · BACK/ENTER: EXIT
            </span>
            <span className="absolute bottom-2 right-3 font-mono text-xs text-cyan-400/80">
              ARGUS OPTICAL SUITE
            </span>
          </div>

          {/* 4 Corner Keystone L-Brackets */}
          <div className="absolute top-[4vh] left-[4vw] w-16 h-16 border-t-4 border-l-4 border-emerald-400 pointer-events-none" />
          <div className="absolute top-[4vh] right-[4vw] w-16 h-16 border-t-4 border-r-4 border-emerald-400 pointer-events-none" />
          <div className="absolute bottom-[4vh] left-[4vw] w-16 h-16 border-b-4 border-l-4 border-emerald-400 pointer-events-none" />
          <div className="absolute bottom-[4vh] right-[4vw] w-16 h-16 border-b-4 border-r-4 border-emerald-400 pointer-events-none" />

          {/* Precision Crosshatch Grid Overlay */}
          <div
            className="absolute inset-0 pointer-events-none opacity-20"
            style={{
              backgroundImage: `
                linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px),
                linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)
              `,
              backgroundSize: "60px 60px",
            }}
          />

          {/* Major Center Crosshair Axes */}
          <div className="absolute inset-x-0 top-1/2 h-0.5 bg-cyan-400/50 pointer-events-none" />
          <div className="absolute inset-y-0 left-1/2 w-0.5 bg-cyan-400/50 pointer-events-none" />

          {/* Center Optical Focus Rings */}
          <div className="relative flex items-center justify-center pointer-events-none">
            <div className="w-[480px] h-[480px] rounded-full border border-cyan-400/60 flex items-center justify-center">
              <div className="w-[360px] h-[360px] rounded-full border border-emerald-400/70 flex items-center justify-center">
                <div className="w-[240px] h-[240px] rounded-full border border-amber-400/80 flex items-center justify-center">
                  <div className="w-[120px] h-[120px] rounded-full border-2 border-white flex flex-col items-center justify-center bg-black/60 shadow-[0_0_30px_rgba(34,211,238,0.3)]">
                    <span className="font-mono text-xs font-bold text-cyan-300">SHARP</span>
                    <span className="font-mono text-[10px] text-zinc-400">FOCUS</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Grayscale Ramp at Bottom for Contrast & Gamma verification */}
          <div className="absolute bottom-[8vh] inset-x-[12vw] flex h-7 rounded border border-white/20 overflow-hidden shadow-lg pointer-events-none">
            {[
              "#000000",
              "#111111",
              "#222222",
              "#333333",
              "#444444",
              "#555555",
              "#666666",
              "#777777",
              "#888888",
              "#999999",
              "#AAAAAA",
              "#BBBBBB",
              "#CCCCCC",
              "#DDDDDD",
              "#EEEEEE",
              "#FFFFFF",
            ].map((hex, i) => (
              <div
                key={hex}
                className="flex-1 flex items-center justify-center text-[9px] font-mono"
                style={{ backgroundColor: hex, color: i < 8 ? "#aaa" : "#222" }}
              >
                {i * 6}%
              </div>
            ))}
          </div>
        </>
      )}

      {mode === "sharpness" && (
        <div className="absolute inset-[5vh] grid grid-cols-3 grid-rows-3 gap-6 pointer-events-none">
          {[
            "TOP-LEFT FOCUS",
            "TOP-CENTER",
            "TOP-RIGHT FOCUS",
            "MID-LEFT",
            "OPTICAL CENTER",
            "MID-RIGHT",
            "BOTTOM-LEFT FOCUS",
            "BOTTOM-CENTER",
            "BOTTOM-RIGHT FOCUS",
          ].map((pos) => (
            <div
              key={pos}
              className="border border-white/25 rounded-xl p-4 flex flex-col items-center justify-center text-center bg-zinc-950/60"
            >
              <span className="font-mono text-xs text-cyan-300 font-bold mb-1">{pos}</span>
              <span className="text-lg font-bold tracking-tight text-white">AaBbCcDd 12345</span>
              <span className="text-xs font-mono text-zinc-200 mt-1">
                The quick brown fox jumps · 12px
              </span>
              <span className="text-[10px] font-mono text-zinc-400 mt-0.5">
                ||||| === +++ ### 0123456789
              </span>
            </div>
          ))}
        </div>
      )}

      {mode === "color" && (
        <div className="absolute inset-[6vh] flex flex-col gap-5 justify-center pointer-events-none">
          <div className="flex-1 grid grid-cols-7 rounded-2xl overflow-hidden border border-white/20">
            {["#FFFFFF", "#FFFF00", "#00FFFF", "#00FF00", "#FF00FF", "#FF0000", "#0000FF"].map(
              (bar) => (
                <div key={bar} style={{ backgroundColor: bar }} />
              ),
            )}
          </div>
          <div className="h-24 grid grid-cols-5 gap-3">
            {[
              { hex: "#F6D5B8", label: "Fair Skin" },
              { hex: "#D9A077", label: "Warm Tan" },
              { hex: "#9E6B47", label: "Deep Brown" },
              { hex: "#4CAF50", label: "Foliage" },
              { hex: "#38BDF8", label: "Sky Reference" },
            ].map((sw) => (
              <div
                key={sw.label}
                className="rounded-xl border border-white/20 flex items-end p-2.5"
                style={{ backgroundColor: sw.hex }}
              >
                <span className="px-2 py-0.5 rounded bg-black/70 text-[11px] font-semibold text-white">
                  {sw.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === "uniformity" && (
        <div className="absolute inset-0 flex pointer-events-none">
          <div className="flex-1 bg-black flex items-end p-6">
            <span className="font-mono text-xs text-zinc-600">0% PURE BLACK (BLEED CHECK)</span>
          </div>
          <div className="flex-1 bg-[#121212] flex items-end p-6">
            <span className="font-mono text-xs text-zinc-500">7% SHADOW DETAIL</span>
          </div>
          <div className="flex-1 bg-[#808080] flex items-end p-6">
            <span className="font-mono text-xs text-black/70">50% GREY UNIFORMITY</span>
          </div>
        </div>
      )}

      {/* Guidance & Mode Switcher Pill */}
      <div
        className="absolute top-[5vh] px-4 py-2 rounded-full bg-zinc-900/95 border border-white/20 backdrop-blur-md shadow-2xl flex flex-wrap items-center justify-center gap-2 z-10"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none" />
        {TEST_MODES.map((m, idx) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              SFX.click();
              setModeIndex(idx);
            }}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              idx === modeIndex
                ? "bg-white text-black font-bold"
                : "bg-white/10 text-zinc-300 hover:bg-white/20"
            }`}
          >
            {m.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => playFocusAcousticPing()}
          className="ml-1 px-3 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-semibold transition-colors"
        >
          🔊 Ping
        </button>
        <button
          type="button"
          onClick={() => {
            SFX.close();
            onClose();
          }}
          className="ml-1 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold text-white transition-colors"
        >
          Done (Exit)
        </button>
      </div>
    </div>,
    document.body,
  );
}
