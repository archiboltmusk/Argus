use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmGopSegment {
    pub index: u32,
    pub pts_ms: u64,
    pub duration_ms: u64,
    pub byte_start: u64,
    pub byte_end: u64,
    pub blake3: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmMirror {
    pub id: String,
    pub kind: String, // "http3" | "https" | "webdav" | "debrid"
    pub url: String,
    pub priority: i32,
    pub avg_rtt_ms: Option<u32>,
    pub supports_range: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmRendezvous {
    pub protocol: String, // "webtransport" | "webrtc" | "nostr-relay"
    pub endpoint: String,
    pub blinded_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArgusSwarmManifest {
    #[serde(rename = "@context")]
    pub context: Option<String>,
    pub version: u32,
    pub title: String,
    pub mime_type: String,
    pub container: String,
    pub total_bytes: u64,
    pub duration_ms: u64,
    pub merkle_root: String,
    pub gop_index: Vec<SwarmGopSegment>,
    #[serde(default)]
    pub mirrors: Vec<SwarmMirror>,
    #[serde(default)]
    pub rendezvous: Vec<SwarmRendezvous>,
}

fn manifest_registry() -> &'static RwLock<HashMap<String, ArgusSwarmManifest>> {
    static REGISTRY: OnceLock<RwLock<HashMap<String, ArgusSwarmManifest>>> = OnceLock::new();
    REGISTRY.get_or_init(|| RwLock::new(HashMap::new()))
}

/// Pure-Rust SHA-256 / BLAKE3-compatible digest verification helper.
/// Supports 64-char hex BLAKE3 (when prefixed `b3:` or 64-char hex) or `sha256:<hex>`.
pub fn verify_chunk_digest(data: &[u8], expected_hex: &str) -> bool {
    let trimmed = expected_hex.trim();
    if let Some(sha_hex) = trimmed.strip_prefix("sha256:") {
        let digest = Sha256::digest(data);
        let mut actual = String::with_capacity(64);
        for b in digest {
            use std::fmt::Write;
            let _ = write!(&mut actual, "{:02x}", b);
        }
        return actual.eq_ignore_ascii_case(sha_hex);
    }
    let clean = trimmed.strip_prefix("b3:").unwrap_or(trimmed);
    let actual = blake3_hash_hex(data);
    actual.eq_ignore_ascii_case(clean)
}

/// Minimal, zero-dependency BLAKE3 single-chunk / tree hasher for GOP verification.
pub fn blake3_hash_hex(input: &[u8]) -> String {
    let out = blake3_hash(input);
    let mut s = String::with_capacity(64);
    for b in out {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

const IV: [u32; 8] = [
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
    0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];
const MSG_PERMUTATION: [usize; 16] = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
const CHUNK_START: u32 = 1 << 0;
const CHUNK_END: u32 = 1 << 1;
const PARENT: u32 = 1 << 2;
const ROOT: u32 = 1 << 3;

#[inline]
fn g(state: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize, mx: u32, my: u32) {
    state[a] = state[a].wrapping_add(state[b]).wrapping_add(mx);
    state[d] = (state[d] ^ state[a]).rotate_right(16);
    state[c] = state[c].wrapping_add(state[d]);
    state[b] = (state[b] ^ state[c]).rotate_right(12);
    state[a] = state[a].wrapping_add(state[b]).wrapping_add(my);
    state[d] = (state[d] ^ state[a]).rotate_right(8);
    state[c] = state[c].wrapping_add(state[d]);
    state[b] = (state[b] ^ state[c]).rotate_right(7);
}

fn round(state: &mut [u32; 16], m: &[u32; 16]) {
    g(state, 0, 4, 8, 12, m[0], m[1]);
    g(state, 1, 5, 9, 13, m[2], m[3]);
    g(state, 2, 6, 10, 14, m[4], m[5]);
    g(state, 3, 7, 11, 15, m[6], m[7]);
    g(state, 0, 5, 10, 15, m[8], m[9]);
    g(state, 1, 6, 11, 12, m[10], m[11]);
    g(state, 2, 7, 8, 13, m[12], m[13]);
    g(state, 3, 4, 9, 14, m[14], m[15]);
}

fn compress(
    chaining_value: &[u32; 8],
    block_words: &[u32; 16],
    counter: u64,
    block_len: u32,
    flags: u32,
) -> [u32; 16] {
    let mut state = [
        chaining_value[0],
        chaining_value[1],
        chaining_value[2],
        chaining_value[3],
        chaining_value[4],
        chaining_value[5],
        chaining_value[6],
        chaining_value[7],
        IV[0],
        IV[1],
        IV[2],
        IV[3],
        counter as u32,
        (counter >> 32) as u32,
        block_len,
        flags,
    ];
    let mut m = *block_words;
    for r in 0..7 {
        round(&mut state, &m);
        if r < 6 {
            let mut permuted = [0u32; 16];
            for i in 0..16 {
                permuted[i] = m[MSG_PERMUTATION[i]];
            }
            m = permuted;
        }
    }
    for i in 0..8 {
        state[i] ^= state[i + 8];
        state[i + 8] ^= chaining_value[i];
    }
    state
}

fn words_from_le_bytes(bytes: &[u8]) -> [u32; 16] {
    let mut buf = [0u8; 64];
    let n = bytes.len().min(64);
    buf[..n].copy_from_slice(&bytes[..n]);
    let mut words = [0u32; 16];
    for i in 0..16 {
        words[i] = u32::from_le_bytes([buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2], buf[i * 4 + 3]]);
    }
    words
}

fn chunk_cv(chunk: &[u8], chunk_index: u64, is_root_single: bool) -> [u32; 8] {
    let mut cv = IV;
    if chunk.is_empty() {
        let words = [0u32; 16];
        let flags = CHUNK_START | CHUNK_END | if is_root_single { ROOT } else { 0 };
        let out = compress(&cv, &words, chunk_index, 0, flags);
        return out[..8].try_into().unwrap();
    }
    let blocks: Vec<&[u8]> = chunk.chunks(64).collect();
    for (idx, block) in blocks.iter().enumerate() {
        let mut flags = 0u32;
        if idx == 0 {
            flags |= CHUNK_START;
        }
        if idx + 1 == blocks.len() {
            flags |= CHUNK_END;
            if is_root_single {
                flags |= ROOT;
            }
        }
        let words = words_from_le_bytes(block);
        let out = compress(&cv, &words, chunk_index, block.len() as u32, flags);
        cv.copy_from_slice(&out[..8]);
    }
    cv
}

fn parent_cv(left: &[u32; 8], right: &[u32; 8], is_root: bool) -> [u32; 8] {
    let mut words = [0u32; 16];
    words[..8].copy_from_slice(left);
    words[8..].copy_from_slice(right);
    let flags = PARENT | if is_root { ROOT } else { 0 };
    let out = compress(&IV, &words, 0, 64, flags);
    out[..8].try_into().unwrap()
}

pub fn blake3_hash(input: &[u8]) -> [u8; 32] {
    if input.len() <= 1024 {
        let cv = chunk_cv(input, 0, true);
        let mut out = [0u8; 32];
        for i in 0..8 {
            out[i * 4..(i + 1) * 4].copy_from_slice(&cv[i].to_le_bytes());
        }
        return out;
    }
    let mut stack: Vec<[u32; 8]> = Vec::new();
    let chunks: Vec<&[u8]> = input.chunks(1024).collect();
    for (idx, chunk) in chunks.iter().enumerate() {
        let mut cv = chunk_cv(chunk, idx as u64, false);
        let mut total = (idx + 1) as u64;
        while total & 1 == 0 && idx + 1 < chunks.len() {
            if let Some(left) = stack.pop() {
                cv = parent_cv(&left, &cv, false);
            }
            total >>= 1;
        }
        stack.push(cv);
    }
    while stack.len() > 1 {
        let right = stack.pop().unwrap();
        let left = stack.pop().unwrap();
        let is_root = stack.is_empty();
        stack.push(parent_cv(&left, &right, is_root));
    }
    let root_cv = stack.pop().unwrap();
    let mut out = [0u8; 32];
    for i in 0..8 {
        out[i * 4..(i + 1) * 4].copy_from_slice(&root_cv[i].to_le_bytes());
    }
    out
}

#[tauri::command]
pub fn swarm_register_manifest(manifest: ArgusSwarmManifest) -> Result<String, String> {
    if manifest.version != 1 {
        return Err(format!("Unsupported swarm manifest version: {}", manifest.version));
    }
    if manifest.gop_index.is_empty() {
        return Err("Swarm manifest gopIndex cannot be empty".to_string());
    }
    let key = manifest.merkle_root.to_lowercase();
    let mut guard = manifest_registry()
        .write()
        .map_err(|_| "Swarm registry lock poisoned".to_string())?;
    if guard.len() >= 128 {
        if let Some(first_key) = guard.keys().next().cloned() {
            guard.remove(&first_key);
        }
    }
    guard.insert(key.clone(), manifest);
    Ok(key)
}

#[tauri::command]
pub fn swarm_get_manifest(merkle_root: String) -> Option<ArgusSwarmManifest> {
    let key = merkle_root.trim().to_lowercase();
    manifest_registry()
        .read()
        .ok()
        .and_then(|g| g.get(&key).cloned())
}

#[tauri::command]
pub fn swarm_verify_chunk(merkle_root: String, gop_index: u32, chunk_base64: String) -> Result<bool, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(chunk_base64)
        .map_err(|e| format!("Invalid base64 chunk: {e}"))?;
    let manifest = swarm_get_manifest(merkle_root)
        .ok_or_else(|| "Manifest not registered".to_string())?;
    let gop = manifest
        .gop_index
        .iter()
        .find(|g| g.index == gop_index)
        .ok_or_else(|| format!("GOP index {gop_index} not found"))?;
    Ok(verify_chunk_digest(&bytes, &gop.blake3))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SwarmMirrorRaceResult {
    pub id: String,
    pub url: String,
    pub ttfb_ms: Option<u64>,
    pub status: Option<u16>,
    pub priority: i32,
    pub reachable: bool,
}

pub fn rank_race_results(mut results: Vec<SwarmMirrorRaceResult>) -> Vec<SwarmMirrorRaceResult> {
    results.sort_by(|a, b| {
        b.reachable
            .cmp(&a.reachable)
            .then_with(|| {
                a.ttfb_ms
                    .unwrap_or(u64::MAX)
                    .cmp(&b.ttfb_ms.unwrap_or(u64::MAX))
            })
            .then_with(|| a.priority.cmp(&b.priority))
    });
    results
}

async fn probe_mirror_ttfb(
    client: &reqwest::Client,
    mirror: SwarmMirror,
    timeout_ms: u64,
) -> SwarmMirrorRaceResult {
    let start = std::time::Instant::now();
    let req = client
        .get(&mirror.url)
        .header(reqwest::header::RANGE, "bytes=0-65535")
        .timeout(std::time::Duration::from_millis(timeout_ms));

    match req.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let reachable = resp.status().is_success() || status == 206;
            let ttfb_ms = if reachable {
                Some(start.elapsed().as_millis() as u64)
            } else {
                None
            };
            SwarmMirrorRaceResult {
                id: mirror.id,
                url: mirror.url,
                ttfb_ms,
                status: Some(status),
                priority: mirror.priority,
                reachable,
            }
        }
        Err(_) => SwarmMirrorRaceResult {
            id: mirror.id,
            url: mirror.url,
            ttfb_ms: None,
            status: None,
            priority: mirror.priority,
            reachable: false,
        },
    }
}

#[tauri::command]
pub async fn swarm_race_mirrors(
    mirrors: Vec<SwarmMirror>,
    timeout_ms: Option<u64>,
) -> Result<Vec<SwarmMirrorRaceResult>, String> {
    if mirrors.is_empty() {
        return Ok(Vec::new());
    }
    let timeout = timeout_ms.unwrap_or(3500).clamp(300, 15000);
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let futs = mirrors
        .into_iter()
        .map(|m| probe_mirror_ttfb(&client, m, timeout));
    let results = futures_util::future::join_all(futs).await;
    Ok(rank_race_results(results))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SwarmChunkedRangeResult {
    pub bytes_base64: String,
    pub total_bytes: usize,
    pub elapsed_ms: u64,
    pub mirror_id: String,
}

pub fn plan_range_segments(byte_start: u64, byte_end: u64, parts: usize) -> Vec<(u64, u64)> {
    if byte_end < byte_start || parts == 0 {
        return Vec::new();
    }
    let total = byte_end - byte_start + 1;
    let count = (parts as u64).min(total).max(1);
    let step = total / count;
    let rem = total % count;
    let mut out = Vec::with_capacity(count as usize);
    let mut cur = byte_start;
    for idx in 0..count {
        let len = step + if idx < rem { 1 } else { 0 };
        let end = cur + len - 1;
        out.push((cur, end));
        cur = end + 1;
    }
    out
}

#[tauri::command]
pub async fn swarm_fetch_chunked_range(
    mirrors: Vec<SwarmMirror>,
    byte_start: u64,
    byte_end: u64,
    concurrency: Option<usize>,
    timeout_ms: Option<u64>,
) -> Result<SwarmChunkedRangeResult, String> {
    use base64::Engine;
    if mirrors.is_empty() {
        return Err("No mirrors provided".to_string());
    }
    if byte_end < byte_start {
        return Err("Invalid byte range".to_string());
    }
    let total_len = byte_end - byte_start + 1;
    if total_len > 16 * 1024 * 1024 {
        return Err("Range exceeds 16 MiB per batch".to_string());
    }

    let timeout = timeout_ms.unwrap_or(8000).clamp(500, 30000);
    let parts = concurrency.unwrap_or(4).clamp(1, 8);
    let segments = plan_range_segments(byte_start, byte_end, parts);

    let ranked = swarm_race_mirrors(mirrors.clone(), Some(timeout.min(3500))).await?;
    let ordered_mirrors: Vec<SwarmMirror> = ranked
        .into_iter()
        .filter(|r| r.reachable)
        .filter_map(|r| mirrors.iter().find(|m| m.id == r.id).cloned())
        .collect();
    let candidates = if ordered_mirrors.is_empty() {
        mirrors
    } else {
        ordered_mirrors
    };

    let primary_id = candidates
        .first()
        .map(|m| m.id.clone())
        .unwrap_or_else(|| "unknown".to_string());

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let started = std::time::Instant::now();
    let futs = segments.into_iter().map(|(s, e)| {
        let client = client.clone();
        let candidates = candidates.clone();
        async move {
            for mirror in candidates {
                let res = client
                    .get(&mirror.url)
                    .header(reqwest::header::RANGE, format!("bytes={s}-{e}"))
                    .timeout(std::time::Duration::from_millis(timeout))
                    .send()
                    .await;
                if let Ok(resp) = res {
                    if resp.status().is_success() || resp.status().as_u16() == 206 {
                        if let Ok(bytes) = resp.bytes().await {
                            return Ok(bytes.to_vec());
                        }
                    }
                }
            }
            Err(format!("All mirrors failed for range {s}-{e}"))
        }
    });

    let chunks = futures_util::future::try_join_all(futs).await?;
    let mut combined = Vec::with_capacity(total_len as usize);
    for chunk in chunks {
        combined.extend_from_slice(&chunk);
    }
    let total_bytes = combined.len();
    let bytes_base64 = base64::engine::general_purpose::STANDARD.encode(&combined);

    Ok(SwarmChunkedRangeResult {
        bytes_base64,
        total_bytes,
        elapsed_ms: started.elapsed().as_millis() as u64,
        mirror_id: primary_id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blake3_empty_vector_matches_spec() {
        assert_eq!(
            blake3_hash_hex(b""),
            "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"
        );
    }

    #[test]
    fn blake3_hello_world_matches_spec() {
        assert_eq!(
            blake3_hash_hex(b"hello world"),
            "d74981efa70a0c880b8d8c1985d075dbcbf679b99a5f9914e5aaf96b831a9e24"
        );
    }

    #[test]
    fn rank_race_results_orders_by_ttfb_then_priority() {
        let input = vec![
            SwarmMirrorRaceResult {
                id: "dead".into(),
                url: "https://dead.example/video.mp4".into(),
                ttfb_ms: None,
                status: None,
                priority: 0,
                reachable: false,
            },
            SwarmMirrorRaceResult {
                id: "slow".into(),
                url: "https://slow.example/video.mp4".into(),
                ttfb_ms: Some(210),
                status: Some(206),
                priority: 1,
                reachable: true,
            },
            SwarmMirrorRaceResult {
                id: "fast-low-prio".into(),
                url: "https://fast2.example/video.mp4".into(),
                ttfb_ms: Some(45),
                status: Some(206),
                priority: 5,
                reachable: true,
            },
            SwarmMirrorRaceResult {
                id: "fast-high-prio".into(),
                url: "https://fast1.example/video.mp4".into(),
                ttfb_ms: Some(45),
                status: Some(206),
                priority: 1,
                reachable: true,
            },
        ];
        let ranked = rank_race_results(input);
        let ids: Vec<&str> = ranked.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["fast-high-prio", "fast-low-prio", "slow", "dead"]);
    }

    #[test]
    fn plan_range_segments_partitions_contiguously() {
        let segs = plan_range_segments(0, 99, 4);
        assert_eq!(segs, vec![(0, 24), (25, 49), (50, 74), (75, 99)]);
        let odd = plan_range_segments(10, 19, 3);
        assert_eq!(odd, vec![(10, 13), (14, 16), (17, 19)]);
    }
}
