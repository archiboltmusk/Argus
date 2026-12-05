import type { Settings } from "@/lib/settings";
import { isMacDesktop } from "@/lib/platform";
import { bufferMpvLines, bufferSizeFor } from "./buffer-profile";
import { passthroughMpvLines } from "./passthrough";
import { getProjectorMpvProperties, isProjectorModeActive } from "./projector-mode";

const QUALITY_LINES: Record<Settings["mpvQuality"], string[]> = {
  balanced: [],
  performance: [
    "scale=bilinear",
    "cscale=bilinear",
    "dscale=bilinear",
    "dither=no",
    "deband=no",
    "vd-lavc-fast=yes",
    "interpolation=no",
    "hdr-compute-peak=no",
  ],
  quality: [
    "scale=ewa_lanczossharp",
    "cscale=ewa_lanczossharp",
    "dscale=mitchell",
    "deband=yes",
    "deband-iterations=2",
    "dither-depth=auto",
    "correct-downscaling=yes",
    "linear-downscaling=yes",
    "sigmoid-upscaling=yes",
    "hdr-compute-peak=yes",
  ],
};

/**
 * Keeps decoded frames in GPU memory. Windows and Linux already default to the
 * non-copy list (`auto-safe`); macOS embeds start on `videotoolbox-copy`, so
 * this is the line that changes behaviour there.
 */
export function zeroCopyHwdecLines(s: Pick<Settings, "mpvZeroCopy" | "mpvHwdec">, mac = isMacDesktop()): string[] {
  if (!s.mpvZeroCopy || s.mpvHwdec === "off") return [];
  return [mac ? "hwdec=videotoolbox" : "hwdec=auto-safe"];
}

export function compileMpvOptions(s: Settings, opts?: { anime4k?: boolean }): string {
  const lines: string[] = [...(QUALITY_LINES[s.mpvQuality] ?? [])];
  if (opts?.anime4k) {
    // mpv runs `scale` after the user shaders, so a bilinear kernel here would
    // undo the upscale Anime4K just performed. Only the bilinear kernels are
    // dropped; the sharp lanczos ones still help and stay on.
    const kept = lines.filter((l) => !/^(scale|cscale|dscale)=bilinear$/.test(l));
    lines.length = 0;
    lines.push(...kept);
  }
  if (s.mpvHwdec === "on") lines.push("hwdec=yes");
  else if (s.mpvHwdec === "off") lines.push("hwdec=no");
  lines.push(...zeroCopyHwdecLines(s));
  lines.push(...passthroughMpvLines(s));
  lines.push(...bufferMpvLines(bufferSizeFor(s)));
  // Locks video to the display refresh and resamples audio to match, which removes
  // the judder 24 fps film shows on a 60 Hz panel. mpv cannot change the OS refresh rate.
  if (s.mpvDisplaySync) lines.push("video-sync=display-resample");
  if (s.mpvDownmixStereo) {
    lines.push("audio-channels=stereo");
    const lfe = Math.max(0, Math.min(2, s.mpvLfeMixLevel ?? 0.707));
    if (Math.abs(lfe - 0.707) > 0.01) {
      lines.push(
        `af-add=@argus-lfe:lavfi=[pan=stereo|FL=FC+0.30*FL+0.30*BL+${lfe.toFixed(2)}*LFE|FR=FC+0.30*FR+0.30*BR+${lfe.toFixed(2)}*LFE]`,
      );
    }
  }
  if (s.mpvDv7To81) {
    lines.push("target-colorspace-hint=yes");
  }
  if (isProjectorModeActive(s)) {
    const projProps = getProjectorMpvProperties({
      enabled: true,
      contrastBoost: s.projectorContrastBoost,
      gammaLift: s.projectorGammaLift,
      highContrastSubtitles: s.projectorHighContrastSubs,
    });
    for (const [k, v] of Object.entries(projProps)) {
      lines.push(`${k}=${v}`);
    }
  }
  if (s.audioDevice && s.audioDevice !== "auto") lines.push(`audio-device=${s.audioDevice}`);
  if (s.playerDisplayPanel === "oled" && s.playerHdrToSdr) lines.push("target-contrast=inf");
  for (const [k, v] of Object.entries(s.mpvTweaks ?? {})) {
    if (v !== "" && v != null) lines.push(`${k}=${v}`);
  }
  return lines.join("\n");
}

export function svpMpvLines(s: Settings, svpActive: boolean): string {
  if (!svpActive || !s.svpVpyPath) return "";
  const vpy = s.svpVpyPath.replace(/\\/g, "/");
  return [`vf=@argus-svp:vapoursynth=[${vpy}]`, "hwdec=auto-copy", "hr-seek-framedrop=no"].join(
    "\n",
  );
}

export function mergeMpvOptions(
  s: Settings,
  svpActive: boolean,
  opts?: { anime4k?: boolean },
): string | undefined {
  const merged = [compileMpvOptions(s, opts), svpMpvLines(s, svpActive), s.mpvExtraOptions || ""]
    .filter((p) => p.trim())
    .join("\n");
  return merged.trim() ? merged : undefined;
}

const RISKY = /^(scripts?|load-script|input-ipc-server|input-conf|input-cmdlist|ytdl-raw-options)$/i;

export type MpvLineCheck = { valid: number; skipped: number; risky: string[] };

export function validateMpvOptions(raw: string): MpvLineCheck {
  let valid = 0;
  let skipped = 0;
  const risky: string[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const body = t.replace(/^--/, "");
    const key = body.split("=")[0].trim();
    if (/^[a-z0-9-]+(=.*)?$/i.test(body) && key) {
      valid++;
      if (RISKY.test(key)) risky.push(key);
    } else {
      skipped++;
    }
  }
  return { valid, skipped, risky };
}
