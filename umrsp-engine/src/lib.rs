use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum UmrspTransport {
    MoqWebtransport,
    WebrtcSwarm,
    HlsFmp4,
    HttpRange,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UmrspProbeResult {
    pub url: String,
    pub ok: bool,
    pub status: u16,
    pub accepts_ranges: bool,
    pub prefix_len: usize,
}

/// Returns compile-time supported transports based on App Store vs. full-swarm feature flags.
pub fn supported_transports() -> Vec<UmrspTransport> {
    #[cfg(feature = "appstore-safe")]
    {
        vec![UmrspTransport::HlsFmp4, UmrspTransport::HttpRange]
    }
    #[cfg(not(feature = "appstore-safe"))]
    {
        vec![
            UmrspTransport::MoqWebtransport,
            UmrspTransport::WebrtcSwarm,
            UmrspTransport::HlsFmp4,
            UmrspTransport::HttpRange,
        ]
    }
}

/// Out-of-process FFmpeg sidecar arguments for zero-reencode fMP4 HLS remuxing,
/// avoiding GPL/FFI cross-compile breaks.
#[cfg(not(feature = "appstore-safe"))]
pub fn build_ffmpeg_fmp4_remux_args(input_url: &str) -> Vec<String> {
    vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-i".into(),
        input_url.to_string(),
        "-c:v".into(),
        "copy".into(),
        "-c:a".into(),
        "copy".into(),
        "-hls_time".into(),
        "4".into(),
        "-hls_segment_type".into(),
        "fmp4".into(),
        "-hls_fmp4_init_filename".into(),
        "init.mp4".into(),
        "-hls_playlist_type".into(),
        "event".into(),
        "-hls_list_size".into(),
        "0".into(),
        "-hls_flags".into(),
        "independent_segments+temp_file".into(),
        "-hls_segment_filename".into(),
        "seg%05d.m4s".into(),
        "-f".into(),
        "hls".into(),
        "video.m3u8".into(),
    ]
}

/// Parallel Stage-2 64 KB Range probe using reqwest.
pub async fn probe_range_64k(client: &reqwest::Client, url: &str) -> UmrspProbeResult {
    let resp = client
        .get(url)
        .timeout(Duration::from_millis(1500))
        .header("range", "bytes=0-65535")
        .send()
        .await;
    match resp {
        Ok(r) => {
            let status = r.status().as_u16();
            let accepts_ranges = status == 206
                || r.headers()
                    .get("accept-ranges")
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|v| v.eq_ignore_ascii_case("bytes"));
            let bytes = r.bytes().await.unwrap_or_default();
            UmrspProbeResult {
                url: url.to_string(),
                ok: status == 200 || status == 206,
                status,
                accepts_ranges,
                prefix_len: bytes.len(),
            }
        }
        Err(_) => UmrspProbeResult {
            url: url.to_string(),
            ok: false,
            status: 0,
            accepts_ranges: false,
            prefix_len: 0,
        },
    }
}
