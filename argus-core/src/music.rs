//! Shared music resolution, lossless ranking, word-synced LRC parsing, and audiophile policy.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MusicSourceKind {
    LocalFile,
    MacCompanion,
    Jellyfin,
    Plex,
    LosslessAddon,
    YoutubeMusic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NetworkCeiling {
    WifiLossless,
    CellularConstrained,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrackCandidate {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub source: MusicSourceKind,
    pub codec: String,
    pub sample_rate_hz: u32,
    pub bit_depth: u8,
    pub bitrate_kbps: u32,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedMusicCandidate {
    pub candidate: MusicTrackCandidate,
    pub score: i32,
    pub tier_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicPlaybackPolicy {
    pub crossfade_ms: u32,
    pub gapless: bool,
    pub skip_silence: bool,
    pub usb_bit_perfect: bool,
    pub network_ceiling: NetworkCeiling,
    pub allow_lossless_on_cellular: bool,
}

impl Default for MusicPlaybackPolicy {
    fn default() -> Self {
        Self {
            crossfade_ms: 0,
            gapless: true,
            skip_silence: false,
            usb_bit_perfect: true,
            network_ceiling: NetworkCeiling::WifiLossless,
            allow_lossless_on_cellular: false,
        }
    }
}

pub fn rank_music_sources(
    candidates: Vec<MusicTrackCandidate>,
    policy: &MusicPlaybackPolicy,
) -> Vec<RankedMusicCandidate> {
    let mut ranked: Vec<RankedMusicCandidate> = candidates
        .into_iter()
        .map(|c| {
            let codec_up = c.codec.to_uppercase();
            let is_lossless = matches!(codec_up.as_str(), "FLAC" | "ALAC" | "WAV" | "AIFF" | "DSD");
            let is_hires = is_lossless && (c.bit_depth >= 24 || c.sample_rate_hz >= 48_000);

            let source_score = match c.source {
                MusicSourceKind::LocalFile => 500,
                MusicSourceKind::MacCompanion => 450,
                MusicSourceKind::Jellyfin | MusicSourceKind::Plex => 400,
                MusicSourceKind::LosslessAddon => 350,
                MusicSourceKind::YoutubeMusic => 150,
            };

            let quality_score = if policy.network_ceiling == NetworkCeiling::CellularConstrained
                && !policy.allow_lossless_on_cellular
            {
                // On constrained cellular, prefer efficient Opus/AAC over multi-megabyte lossless
                if !is_lossless && c.bitrate_kbps >= 128 {
                    250
                } else {
                    100
                }
            } else if is_hires {
                350
            } else if is_lossless {
                260
            } else {
                (c.bitrate_kbps.min(320) as i32) / 2
            };

            let tier_label = if is_hires {
                format!(
                    "Hi-Res {} · {}-bit/{}kHz",
                    codec_up,
                    c.bit_depth.max(24),
                    c.sample_rate_hz / 1000
                )
            } else if is_lossless {
                format!(
                    "Lossless {} · {}-bit/{}kHz",
                    codec_up,
                    c.bit_depth.max(16),
                    c.sample_rate_hz.max(44100) / 1000
                )
            } else {
                format!("{} · {}kbps", codec_up, c.bitrate_kbps.max(128))
            };

            RankedMusicCandidate {
                candidate: c,
                score: source_score + quality_score,
                tier_label,
            }
        })
        .collect();

    ranked.sort_by_key(|r| std::cmp::Reverse(r.score));
    ranked
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    pub words: Vec<LyricWord>,
}

fn parse_timestamp_ms(tag: &str) -> Option<u64> {
    let clean = tag.trim();
    let (mins_str, sec_part) = clean.split_once(':')?;
    let mins: u64 = mins_str.parse().ok()?;
    let (secs_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, f),
        None => (sec_part, "0"),
    };
    let secs: u64 = secs_str.parse().ok()?;
    let frac_ms: u64 = match frac_str.len() {
        0 => 0,
        1 => frac_str.parse::<u64>().ok()? * 100,
        2 => frac_str.parse::<u64>().ok()? * 10,
        _ => frac_str[..3].parse::<u64>().ok()?,
    };
    Some(mins * 60_000 + secs * 1_000 + frac_ms)
}

/// Parses standard `[mm:ss.xx]` LRC and enhanced word-synced `<mm:ss.xx>` LRC.
pub fn parse_synced_lrc(raw_lrc: &str) -> Vec<LyricLine> {
    let mut lines: Vec<LyricLine> = Vec::new();

    for raw_line in raw_lrc.lines() {
        let trimmed = raw_line.trim();
        if !trimmed.starts_with('[') {
            continue;
        }
        let Some(close_idx) = trimmed.find(']') else {
            continue;
        };
        let ts_str = &trimmed[1..close_idx];
        let Some(line_start_ms) = parse_timestamp_ms(ts_str) else {
            continue;
        };
        let body = trimmed[close_idx + 1..].trim();
        if body.is_empty() {
            continue;
        }

        let mut words: Vec<LyricWord> = Vec::new();
        let mut plain_parts: Vec<String> = Vec::new();

        if body.contains('<') && body.contains('>') {
            let mut rest = body;
            while let Some(lt) = rest.find('<') {
                let prefix = rest[..lt].trim();
                if !prefix.is_empty() && words.is_empty() {
                    words.push(LyricWord {
                        start_ms: line_start_ms,
                        end_ms: line_start_ms + 300,
                        text: prefix.to_string(),
                    });
                    plain_parts.push(prefix.to_string());
                }
                let after_lt = &rest[lt + 1..];
                let Some(gt) = after_lt.find('>') else {
                    break;
                };
                let w_ts = parse_timestamp_ms(&after_lt[..gt]).unwrap_or(line_start_ms);
                let after_gt = &after_lt[gt + 1..];
                let next_lt = after_gt.find('<').unwrap_or(after_gt.len());
                let word_text = after_gt[..next_lt].trim();
                if !word_text.is_empty() {
                    if let Some(prev) = words.last_mut() {
                        prev.end_ms = w_ts.max(prev.start_ms + 50);
                    }
                    words.push(LyricWord {
                        start_ms: w_ts,
                        end_ms: w_ts + 350,
                        text: word_text.to_string(),
                    });
                    plain_parts.push(word_text.to_string());
                }
                rest = &after_gt[next_lt..];
            }
        }

        let text = if plain_parts.is_empty() {
            body.to_string()
        } else {
            plain_parts.join(" ")
        };

        lines.push(LyricLine {
            start_ms: line_start_ms,
            end_ms: line_start_ms + 4_000,
            text,
            words,
        });
    }

    lines.sort_by_key(|l| l.start_ms);
    for i in 0..lines.len().saturating_sub(1) {
        let next_start = lines[i + 1].start_ms;
        let line_end = next_start.max(lines[i].start_ms + 200);
        lines[i].end_ms = line_end;
        if let Some(last_word) = lines[i].words.last_mut() {
            last_word.end_ms = line_end.max(last_word.start_ms + 50);
        }
    }
    lines
}

// ── Automix (BPM + Camelot Key + Vocal-Clear Phrase Planner) ──────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackAnalysis {
    pub bpm: f32,
    pub camelot_key: String,
    pub grid_confidence: f32,
    pub outro_vocal_clear_bars: u8,
    pub intro_vocal_clear_bars: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomixBlendPlan {
    pub tempo_ratio: f32,
    pub key_compatible: bool,
    pub out_bars: u8,
    pub in_bars: u8,
    pub bass_swap_at_pct: u8,
    pub blend_duration_ms: u32,
    pub status_line: String,
}

fn parse_camelot(key: &str) -> Option<(u8, char)> {
    let trimmed = key.trim().to_uppercase();
    if trimmed.len() < 2 {
        return None;
    }
    let letter = trimmed.chars().last()?;
    if letter != 'A' && letter != 'B' {
        return None;
    }
    let num: u8 = trimmed[..trimmed.len() - 1].parse().ok()?;
    if (1..=12).contains(&num) {
        Some((num, letter))
    } else {
        None
    }
}

pub fn is_camelot_compatible(a: &str, b: &str) -> bool {
    let Some((na, la)) = parse_camelot(a) else {
        return false;
    };
    let Some((nb, lb)) = parse_camelot(b) else {
        return false;
    };
    if na == nb && la == lb {
        return true;
    }
    if na == nb && la != lb {
        return true;
    }
    if la == lb {
        let diff = (na as i8 - nb as i8).abs();
        return diff == 1 || diff == 11;
    }
    false
}

pub fn plan_automix_transition(
    current: &TrackAnalysis,
    next: &TrackAnalysis,
    max_blend_bars: u8,
) -> AutomixBlendPlan {
    let cap = max_blend_bars.clamp(2, 16);
    let raw_ratio = if current.bpm > 20.0 && next.bpm > 20.0 {
        current.bpm / next.bpm
    } else {
        1.0
    };
    let tempo_matched = (0.92..=1.08).contains(&raw_ratio);
    let tempo_ratio = if tempo_matched { raw_ratio } else { 1.0 };
    let key_compatible = is_camelot_compatible(&current.camelot_key, &next.camelot_key);

    let out_bars = current.outro_vocal_clear_bars.clamp(2, cap);
    let in_bars = next.intro_vocal_clear_bars.clamp(2, cap);
    let active_bars = out_bars.min(in_bars).max(2);
    let bpm_ref = current.bpm.max(60.0);
    let ms_per_bar = (60_000.0 / bpm_ref) * 4.0;
    let blend_duration_ms = (active_bars as f32 * ms_per_bar).round() as u32;

    let status_line = if tempo_matched {
        format!(
            "Automix · out {}-bar, clear by lyrics · in {}-bar, clear by lyrics · {:.0} BPM {} ({:.2})",
            out_bars,
            in_bars,
            current.bpm,
            current.camelot_key,
            current.grid_confidence.clamp(0.0, 1.0)
        )
    } else {
        format!(
            "Automix · crossfade fallback (BPM {:.0} → {:.0})",
            current.bpm, next.bpm
        )
    };

    AutomixBlendPlan {
        tempo_ratio,
        key_compatible,
        out_bars,
        in_bars,
        bass_swap_at_pct: 50,
        blend_duration_ms,
        status_line,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomixDspFrame {
    pub progress: f32,
    pub outgoing_gain: f32,
    pub incoming_gain: f32,
    pub outgoing_low_db: f32,
    pub incoming_low_db: f32,
    pub active_tempo_ratio: f32,
}

/// Computes equal-power crossfade gains, halfway bass-swap EQ (at `bass_swap_at_pct`),
/// and smooth tempo ramping for a given normalized transition progress `[0.0, 1.0]`.
pub fn compute_automix_dsp_frame(plan: &AutomixBlendPlan, raw_progress: f32) -> AutomixDspFrame {
    let p = raw_progress.clamp(0.0, 1.0);
    let theta = p * std::f32::consts::FRAC_PI_2;
    let outgoing_gain = theta.cos().clamp(0.0, 1.0);
    let incoming_gain = theta.sin().clamp(0.0, 1.0);

    let swap = (plan.bass_swap_at_pct.clamp(10, 90) as f32) / 100.0;
    let swap_width = 0.14;
    let swap_t = ((p - (swap - swap_width * 0.5)) / swap_width).clamp(0.0, 1.0);
    let outgoing_low_db = -18.0 * swap_t;
    let incoming_low_db = -18.0 * (1.0 - swap_t);

    let active_tempo_ratio = plan.tempo_ratio + (1.0 - plan.tempo_ratio) * p;

    AutomixDspFrame {
        progress: p,
        outgoing_gain,
        incoming_gain,
        outgoing_low_db,
        incoming_low_db,
        active_tempo_ratio,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BestPartWindow {
    pub start_sec: f32,
    pub end_sec: f32,
    pub confidence: f32,
}

/// Estimates the high-energy chorus / "best part" jump timestamp using duration and
/// optional lyric density peaks (falling back to the classic ~32% song hook point).
pub fn estimate_best_part(duration_sec: f32, lyric_starts_sec: &[f32]) -> BestPartWindow {
    if duration_sec <= 20.0 {
        return BestPartWindow {
            start_sec: 0.0,
            end_sec: duration_sec.max(0.0),
            confidence: 0.2,
        };
    }
    if lyric_starts_sec.len() >= 8 {
        let window_sec = 20.0_f32;
        let min_start = duration_sec * 0.20;
        let max_start = duration_sec * 0.68;
        let mut best_start = duration_sec * 0.32;
        let mut best_count = 0usize;
        for &t in lyric_starts_sec {
            if t < min_start || t > max_start {
                continue;
            }
            let count = lyric_starts_sec
                .iter()
                .filter(|&&x| x >= t && x <= t + window_sec)
                .count();
            if count > best_count {
                best_count = count;
                best_start = t;
            }
        }
        return BestPartWindow {
            start_sec: best_start,
            end_sec: (best_start + window_sec).min(duration_sec),
            confidence: 0.85,
        };
    }
    let start = (duration_sec * 0.32).clamp(15.0, (duration_sec - 15.0).max(15.0));
    BestPartWindow {
        start_sec: start,
        end_sec: (start + 25.0).min(duration_sec),
        confidence: 0.55,
    }
}

// ── Multi-Provider Synced Lyrics Cascade & LRC Export ─────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LyricProviderId {
    LrcRed,
    BiniLyrics,
    BetterLyrics,
    BetterLyricsPortato,
    PaxSenix,
    LyricsPlus,
    Unison,
    YoutubeCaptions,
    YoutubeMusic,
    KuGou,
    Lrclib,
    Musixmatch,
    Genius,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricCandidateResult {
    pub provider: LyricProviderId,
    pub lines: Vec<LyricLine>,
    pub has_word_timing: bool,
}

pub fn select_best_lyric_candidate(
    candidates: Vec<LyricCandidateResult>,
    priority_order: &[LyricProviderId],
    prefer_syllable_timing: bool,
) -> Option<LyricCandidateResult> {
    let valid: Vec<LyricCandidateResult> = candidates
        .into_iter()
        .filter(|c| !c.lines.is_empty())
        .collect();
    if valid.is_empty() {
        return None;
    }
    let rank_of = |p: LyricProviderId| -> usize {
        priority_order
            .iter()
            .position(|&x| x == p)
            .unwrap_or(priority_order.len())
    };
    let mut sorted = valid;
    sorted.sort_by(|a, b| {
        if prefer_syllable_timing {
            b.has_word_timing
                .cmp(&a.has_word_timing)
                .then_with(|| rank_of(a.provider).cmp(&rank_of(b.provider)))
        } else {
            rank_of(a.provider).cmp(&rank_of(b.provider))
        }
    });
    sorted.into_iter().next()
}

pub fn serialize_to_lrc(lines: &[LyricLine], title: Option<&str>, artist: Option<&str>) -> String {
    let mut out = String::new();
    if let Some(t) = title.filter(|s| !s.trim().is_empty()) {
        out.push_str(&format!("[ti:{}]\n", t.trim()));
    }
    if let Some(a) = artist.filter(|s| !s.trim().is_empty()) {
        out.push_str(&format!("[ar:{}]\n", a.trim()));
    }
    for line in lines {
        let mins = line.start_ms / 60_000;
        let secs = (line.start_ms % 60_000) / 1_000;
        let centis = (line.start_ms % 1_000) / 10;
        if line.words.is_empty() {
            out.push_str(&format!(
                "[{:02}:{:02}.{:02}]{}\n",
                mins, secs, centis, line.text
            ));
        } else {
            out.push_str(&format!("[{:02}:{:02}.{:02}]", mins, secs, centis));
            for w in &line.words {
                let wm = w.start_ms / 60_000;
                let ws = (w.start_ms % 60_000) / 1_000;
                let wc = (w.start_ms % 1_000) / 10;
                out.push_str(&format!("<{:02}:{:02}.{:02}>{} ", wm, ws, wc, w.text));
            }
            out.push('\n');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lossless_local_outranks_ytm_on_wifi() {
        let candidates = vec![
            MusicTrackCandidate {
                id: "ytm".into(),
                title: "Track".into(),
                artist: "Artist".into(),
                album: None,
                source: MusicSourceKind::YoutubeMusic,
                codec: "OPUS".into(),
                sample_rate_hz: 48_000,
                bit_depth: 16,
                bitrate_kbps: 160,
                url: "https://ytm.example/1".into(),
            },
            MusicTrackCandidate {
                id: "flac".into(),
                title: "Track".into(),
                artist: "Artist".into(),
                album: None,
                source: MusicSourceKind::MacCompanion,
                codec: "FLAC".into(),
                sample_rate_hz: 96_000,
                bit_depth: 24,
                bitrate_kbps: 2800,
                url: "http://mac.local/1.flac".into(),
            },
        ];
        let ranked = rank_music_sources(candidates, &MusicPlaybackPolicy::default());
        assert_eq!(ranked[0].candidate.id, "flac");
        assert!(ranked[0].tier_label.starts_with("Hi-Res FLAC"));
    }

    #[test]
    fn parses_enhanced_word_synced_lrc() {
        let raw = "[00:12.50]<00:12.50>Hello <00:13.00>world\n[00:15.00]Next line";
        let lines = parse_synced_lrc(raw);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].start_ms, 12_500);
        assert_eq!(lines[0].end_ms, 15_000);
        assert_eq!(lines[0].words.len(), 2);
        assert_eq!(lines[0].words[0].text, "Hello");
        assert_eq!(lines[0].words[1].start_ms, 13_000);
    }

    #[test]
    fn plans_camelot_automix_transition() {
        let cur = TrackAnalysis {
            bpm: 143.0,
            camelot_key: "11B".into(),
            grid_confidence: 1.0,
            outro_vocal_clear_bars: 4,
            intro_vocal_clear_bars: 2,
        };
        let nxt = TrackAnalysis {
            bpm: 140.0,
            camelot_key: "12B".into(),
            grid_confidence: 0.96,
            outro_vocal_clear_bars: 4,
            intro_vocal_clear_bars: 2,
        };
        let plan = plan_automix_transition(&cur, &nxt, 16);
        assert!(plan.key_compatible);
        assert!(plan.tempo_ratio > 1.0);
        assert_eq!(plan.in_bars, 2);
        assert!(plan.status_line.contains("143 BPM 11B"));
    }
}
