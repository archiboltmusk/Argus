export type TitleAliasInput = {
  imdbId?: string;
  tmdbId?: string;
  title: string;
  originalTitle?: string;
  romanizedTitle?: string;
  festivalTitles?: string[];
  director?: string;
  year?: number;
};

export type RuntimeVerificationResult = {
  valid: boolean;
  matchedMode: "standard" | "pal-25fps-speedup" | "mismatch";
  deltaPct: number;
  languageMatched: boolean;
  reason: string;
};

/**
 * Expands IMDb/TMDB metadata into multi-lingual aliases, original native title,
 * romanized transliterations, festival titles, and Director Last Name + Year.
 */
export function expandTitleAliases(input: TitleAliasInput): string[] {
  const aliases = new Set<string>();
  const add = (val?: string) => {
    const clean = val?.trim();
    if (clean) aliases.add(clean);
  };

  add(input.title);
  add(input.originalTitle);
  add(input.romanizedTitle);
  if (input.year) {
    add(`${input.title} ${input.year}`);
    if (input.originalTitle) add(`${input.originalTitle} ${input.year}`);
  }
  for (const fest of input.festivalTitles ?? []) {
    add(fest);
  }
  if (input.director?.trim()) {
    const parts = input.director.trim().split(/\s+/);
    const lastName = parts[parts.length - 1];
    if (lastName && input.year) {
      add(`${lastName} ${input.year}`);
    } else if (lastName) {
      add(`${lastName} ${input.title}`);
    }
  }
  if (input.imdbId?.trim()) add(input.imdbId.trim());

  return Array.from(aliases);
}

/**
 * Verifies an archival candidate by a +/-5% runtime window (including 24fps -> 25fps
 * PAL 4% speedup) and optional audio language track matching.
 */
export function verifyCandidateRuntime(params: {
  expectedRuntimeMin: number;
  candidateDurationSec: number;
  expectedLangs?: string[];
  candidateAudioLangs?: string[];
}): RuntimeVerificationResult {
  const { expectedRuntimeMin, candidateDurationSec, expectedLangs, candidateAudioLangs } = params;
  if (!Number.isFinite(expectedRuntimeMin) || expectedRuntimeMin <= 0 || candidateDurationSec <= 0) {
    return {
      valid: false,
      matchedMode: "mismatch",
      deltaPct: 100,
      languageMatched: false,
      reason: "Missing runtime metadata for verification",
    };
  }

  const expectedSec = expectedRuntimeMin * 60;
  const palExpectedSec = expectedSec * (24 / 25); // 4% PAL speedup
  const stdDeltaPct = Math.abs(candidateDurationSec - expectedSec) / expectedSec * 100;
  const palDeltaPct = Math.abs(candidateDurationSec - palExpectedSec) / palExpectedSec * 100;

  let languageMatched = true;
  if (expectedLangs && expectedLangs.length > 0 && candidateAudioLangs && candidateAudioLangs.length > 0) {
    const normExpected = new Set(expectedLangs.map((l) => l.trim().toLowerCase().slice(0, 2)));
    languageMatched = candidateAudioLangs.some((l) =>
      normExpected.has(l.trim().toLowerCase().slice(0, 2)),
    );
  }

  if (stdDeltaPct <= 5.0 && languageMatched) {
    return {
      valid: true,
      matchedMode: "standard",
      deltaPct: Math.round(stdDeltaPct * 100) / 100,
      languageMatched,
      reason: `Runtime matched within ${stdDeltaPct.toFixed(1)}%`,
    };
  }

  if (palDeltaPct <= 5.0 && languageMatched) {
    return {
      valid: true,
      matchedMode: "pal-25fps-speedup",
      deltaPct: Math.round(palDeltaPct * 100) / 100,
      languageMatched,
      reason: `Runtime matched 24->25fps PAL speedup within ${palDeltaPct.toFixed(1)}%`,
    };
  }

  return {
    valid: false,
    matchedMode: "mismatch",
    deltaPct: Math.round(Math.min(stdDeltaPct, palDeltaPct) * 100) / 100,
    languageMatched,
    reason: !languageMatched
      ? "Audio language track mismatch"
      : `Runtime delta ${Math.min(stdDeltaPct, palDeltaPct).toFixed(1)}% exceeds +/-5% window`,
  };
}
