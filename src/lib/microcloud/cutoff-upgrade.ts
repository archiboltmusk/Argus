import type { ScoredStream } from "@/lib/streams/types";

export type CutoffCustomFormatScore = {
  score: number;
  matchedRules: string[];
  disqualified: boolean;
};

export type FfprobeVerification = {
  videoCodec: string;
  audioCodec?: string;
  dolbyVisionProfile?: number;
  width?: number;
  height?: number;
  sha256?: string;
};

export const DEFAULT_UPGRADE_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours
const COOLDOWN_STORAGE_KEY = "argus.cutoff-upgrade-cooldown.v1";

/**
 * Custom format scoring rules:
 * AV1 (+15), Dolby Vision Profile 8 (+25), FLAC/EAC3 (+10), CAM/TS/SCR (-1000).
 */
export function computeCustomFormatScore(input: {
  title?: string;
  codec?: string;
  hdrFormat?: string;
  dolbyVisionProfile?: number;
  audioCodec?: string;
  source?: string;
}): CutoffCustomFormatScore {
  const text = `${input.title ?? ""} ${input.codec ?? ""} ${input.hdrFormat ?? ""} ${input.audioCodec ?? ""} ${input.source ?? ""}`.toLowerCase();
  const matchedRules: string[] = [];
  let score = 0;
  let disqualified = false;

  if (/\b(cam|ts|hdts|telesync|telecine|scr|screener)\b/.test(text)) {
    score -= 1000;
    disqualified = true;
    matchedRules.push("CAM/TS (-1000)");
  }
  if (/\bav1\b/.test(text)) {
    score += 15;
    matchedRules.push("AV1 (+15)");
  }
  if (
    input.dolbyVisionProfile === 8 ||
    /\bdv[\s._-]*p8\b|\bprofile[\s._-]*8\b|\bdv\+hdr10\b/.test(text)
  ) {
    score += 25;
    matchedRules.push("DV Profile 8 (+25)");
  }
  if (/\b(flac|eac3|e-ac-3|dd\+|ddp)\b/.test(text)) {
    score += 10;
    matchedRules.push("FLAC/EAC3 (+10)");
  }

  return { score, matchedRules, disqualified };
}

function readCooldowns(): Record<string, number> {
  try {
    const raw = localStorage.getItem(COOLDOWN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeCooldowns(map: Record<string, number>): void {
  try {
    localStorage.setItem(COOLDOWN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function isTitleInUpgradeCooldown(
  titleId: string,
  now = Date.now(),
  cooldownMs = DEFAULT_UPGRADE_COOLDOWN_MS,
): boolean {
  const ts = readCooldowns()[titleId];
  return typeof ts === "number" && now - ts < cooldownMs;
}

export function recordTitleUpgrade(titleId: string, now = Date.now()): void {
  const map = readCooldowns();
  map[titleId] = now;
  writeCooldowns(map);
}

/**
 * Verifies a candidate upgrade with actual ffprobe metadata (preventing mislabeled-remux thrashing)
 * and enforces per-title cooldown + hash verification before atomic replacement.
 */
export function evaluateCutoffUnmetUpgrade(params: {
  titleId: string;
  currentScore: number;
  candidate: ScoredStream;
  probe: FfprobeVerification;
  expectedSha256?: string;
  now?: number;
}): {
  approved: boolean;
  reason: string;
  candidateFormatScore: CutoffCustomFormatScore;
  needsSubtitleResync: boolean;
} {
  const now = params.now ?? Date.now();
  if (isTitleInUpgradeCooldown(params.titleId, now)) {
    return {
      approved: false,
      reason: "Title is within per-title upgrade cooldown window",
      candidateFormatScore: { score: 0, matchedRules: [], disqualified: false },
      needsSubtitleResync: false,
    };
  }

  if (params.expectedSha256 && params.probe.sha256 && params.probe.sha256 !== params.expectedSha256) {
    return {
      approved: false,
      reason: "SHA-256 hash mismatch on replacement candidate",
      candidateFormatScore: { score: 0, matchedRules: [], disqualified: false },
      needsSubtitleResync: false,
    };
  }

  const fmt = computeCustomFormatScore({
    title: params.candidate.title,
    codec: params.probe.videoCodec,
    hdrFormat: params.candidate.hdrFormat ?? undefined,
    dolbyVisionProfile: params.probe.dolbyVisionProfile,
    audioCodec: params.probe.audioCodec ?? params.candidate.audio?.codec,
    source: params.candidate.source,
  });

  if (fmt.disqualified) {
    return {
      approved: false,
      reason: "Candidate disqualified (CAM/TS)",
      candidateFormatScore: fmt,
      needsSubtitleResync: false,
    };
  }

  const totalCandidateScore = (params.candidate.score ?? 0) + fmt.score;
  if (totalCandidateScore <= params.currentScore) {
    return {
      approved: false,
      reason: "Candidate custom format score does not beat current release",
      candidateFormatScore: fmt,
      needsSubtitleResync: false,
    };
  }

  return {
    approved: true,
    reason: `Cutoff upgrade approved (${fmt.matchedRules.join(", ") || "higher verified score"})`,
    candidateFormatScore: fmt,
    needsSubtitleResync: true,
  };
}
