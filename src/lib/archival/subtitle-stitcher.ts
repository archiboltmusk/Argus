export type SubtitleStitchSource = "opensubtitles" | "subscene-mirror" | "github-archive";

export type StitchedSubtitleResult = {
  mode: "synced-sub" | "silero-vad-whisper";
  subtitleUrl?: string;
  source?: SubtitleStitchSource;
  vadConfig?: {
    vadBackend: "silero";
    speechThreshold: number;
    minSpeechDurationMs: number;
    maxSilenceGapMs: number;
    suppressSilenceHallucinations: true;
  };
};

/**
 * Selects between cross-source waveform-aligned subtitles (OpenSubtitles, Subscene mirrors,
 * GitHub archives) and Silero-VAD speech-gated Whisper transcription+translation fallback
 * to prevent silence hallucinations in quiet archival cinema.
 */
export function planArchivalSubtitleStitch(params: {
  availableSubtitles: Array<{ url: string; source: SubtitleStitchSource; lang: string }>;
  preferredLang: string;
}): StitchedSubtitleResult {
  const pref = params.preferredLang.trim().toLowerCase().slice(0, 2);
  const exact = params.availableSubtitles.find(
    (s) => s.lang.trim().toLowerCase().slice(0, 2) === pref,
  );
  if (exact) {
    return {
      mode: "synced-sub",
      subtitleUrl: exact.url,
      source: exact.source,
    };
  }

  const anySub = params.availableSubtitles[0];
  if (anySub) {
    return {
      mode: "synced-sub",
      subtitleUrl: anySub.url,
      source: anySub.source,
    };
  }

  return {
    mode: "silero-vad-whisper",
    vadConfig: {
      vadBackend: "silero",
      speechThreshold: 0.5,
      minSpeechDurationMs: 250,
      maxSilenceGapMs: 600,
      suppressSilenceHallucinations: true,
    },
  };
}
