use axum::body::Body;
use axum::extract::Path;
use axum::http::{header, HeaderMap, Response, StatusCode};
use quick_xml::events::Event;
use quick_xml::Reader;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NntpConfig {
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
    pub use_tls: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NzbSegment {
    pub number: u32,
    pub bytes: u64,
    pub message_id: String,
    pub start_offset: u64,
    pub end_offset: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NzbFileEntry {
    pub subject: String,
    pub filename: String,
    pub total_bytes: u64,
    pub segments: Vec<NzbSegment>,
}

#[derive(Debug, Clone)]
pub struct UsenetSession {
    pub config: NntpConfig,
    pub file: NzbFileEntry,
    pub article_cache: Arc<Mutex<HashMap<u32, Vec<u8>>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsenetSessionInfo {
    pub session_id: String,
    pub filename: String,
    pub total_bytes: u64,
    pub segment_count: usize,
    pub stream_path: String,
}

fn sessions() -> &'static Mutex<HashMap<String, UsenetSession>> {
    static S: OnceLock<Mutex<HashMap<String, UsenetSession>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(HashMap::new()))
}

fn extract_filename_from_subject(subject: &str) -> String {
    if let Some(first_q) = subject.find('"') {
        if let Some(second_q) = subject[first_q + 1..].find('"') {
            let candidate = &subject[first_q + 1..first_q + 1 + second_q];
            if !candidate.trim().is_empty() {
                return candidate.trim().to_string();
            }
        }
    }
    subject.trim().to_string()
}

fn is_media_filename(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".mkv")
        || lower.ends_with(".mp4")
        || lower.ends_with(".avi")
        || lower.ends_with(".mov")
        || lower.ends_with(".webm")
        || lower.ends_with(".ts")
        || lower.ends_with(".m4v")
}

pub fn parse_nzb(xml: &str) -> Result<Vec<NzbFileEntry>, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut files: Vec<NzbFileEntry> = Vec::new();
    let mut current_subject: Option<String> = None;
    let mut current_segments: Vec<(u32, u64, String)> = Vec::new();
    let mut active_seg: Option<(u32, u64)> = None;
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => match e.name().as_ref() {
                b"file" => {
                    let mut subj = String::from("stream.mkv");
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == b"subject" {
                            if let Ok(v) = attr.decoded_and_normalized_value(quick_xml::XmlVersion::Implicit1_0, reader.decoder()) {
                                subj = v.into_owned();
                            }
                        }
                    }
                    current_subject = Some(subj);
                    current_segments.clear();
                }
                b"segment" => {
                    let mut num = 0u32;
                    let mut bytes = 0u64;
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == b"number" {
                            if let Ok(v) = attr.decoded_and_normalized_value(quick_xml::XmlVersion::Implicit1_0, reader.decoder()) {
                                num = v.parse().unwrap_or(0);
                            }
                        } else if attr.key.as_ref() == b"bytes" {
                            if let Ok(v) = attr.decoded_and_normalized_value(quick_xml::XmlVersion::Implicit1_0, reader.decoder()) {
                                bytes = v.parse().unwrap_or(0);
                            }
                        }
                    }
                    active_seg = Some((num, bytes));
                }
                _ => {}
            },
            Ok(Event::Text(t)) => {
                if let Some((num, bytes)) = active_seg.take() {
                    if let Ok(id) = t.decode() {
                        let clean = id.trim().trim_matches(['<', '>']).to_string();
                        if !clean.is_empty() {
                            current_segments.push((num, bytes, clean));
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                if e.name().as_ref() == b"segment" {
                    active_seg = None;
                } else if e.name().as_ref() == b"file" {
                    if let Some(subject) = current_subject.take() {
                        current_segments.sort_by_key(|s| s.0);
                        let mut offset = 0u64;
                        let mut segs = Vec::with_capacity(current_segments.len());
                        for (number, bytes, message_id) in current_segments.drain(..) {
                            let start = offset;
                            let end = offset.saturating_add(bytes);
                            offset = end;
                            segs.push(NzbSegment {
                                number,
                                bytes,
                                message_id,
                                start_offset: start,
                                end_offset: end,
                            });
                        }
                        if !segs.is_empty() {
                            let filename = extract_filename_from_subject(&subject);
                            files.push(NzbFileEntry {
                                subject,
                                filename,
                                total_bytes: offset,
                                segments: segs,
                            });
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("Invalid NZB XML: {}", e)),
            _ => {}
        }
        buf.clear();
    }

    Ok(files)
}

/// Decodes a yEnc-encoded NNTP article body into raw binary bytes.
pub fn decode_yenc(raw_lines: &[Vec<u8>]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut in_body = false;

    for line in raw_lines {
        if line.starts_with(b"=ybegin ") {
            in_body = true;
            continue;
        }
        if line.starts_with(b"=ypart ") {
            in_body = true;
            continue;
        }
        if line.starts_with(b"=yend ") {
            break;
        }
        if !in_body {
            continue;
        }

        // NNTP dot-unstuffing
        let slice = if line.starts_with(b"..") {
            &line[1..]
        } else {
            line.as_slice()
        };

        let mut i = 0;
        while i < slice.len() {
            let b = slice[i];
            if b == b'\r' || b == b'\n' {
                i += 1;
                continue;
            }
            if b == b'=' && i + 1 < slice.len() {
                let esc = slice[i + 1];
                out.push(esc.wrapping_sub(64).wrapping_sub(42));
                i += 2;
            } else {
                out.push(b.wrapping_sub(42));
                i += 1;
            }
        }
    }

    out
}

async fn nntp_connect_and_auth(
    cfg: &NntpConfig,
) -> Result<BufReader<TcpStream>, String> {
    let addr = format!("{}:{}", cfg.host.trim(), cfg.port);
    let stream = TcpStream::connect(&addr)
        .await
        .map_err(|e| format!("NNTP connect failed ({}): {}", addr, e))?;
    let mut reader = BufReader::new(stream);

    let mut greeting = String::new();
    reader
        .read_line(&mut greeting)
        .await
        .map_err(|e| format!("NNTP greeting read failed: {}", e))?;
    if !greeting.starts_with("200") && !greeting.starts_with("201") {
        return Err(format!("NNTP rejected connection: {}", greeting.trim()));
    }

    if let Some(user) = cfg.username.as_deref().filter(|u| !u.is_empty()) {
        let cmd = format!("AUTHINFO USER {}\r\n", user);
        reader
            .get_mut()
            .write_all(cmd.as_bytes())
            .await
            .map_err(|e| format!("NNTP auth user write failed: {}", e))?;
        let mut resp = String::new();
        reader
            .read_line(&mut resp)
            .await
            .map_err(|e| format!("NNTP auth user read failed: {}", e))?;
        if resp.starts_with("381") {
            let pass = cfg.password.as_deref().unwrap_or("");
            let pcmd = format!("AUTHINFO PASS {}\r\n", pass);
            reader
                .get_mut()
                .write_all(pcmd.as_bytes())
                .await
                .map_err(|e| format!("NNTP auth pass write failed: {}", e))?;
            resp.clear();
            reader
                .read_line(&mut resp)
                .await
                .map_err(|e| format!("NNTP auth pass read failed: {}", e))?;
        }
        if !resp.starts_with("281") && !resp.starts_with("200") {
            return Err(format!("NNTP auth failed: {}", resp.trim()));
        }
    }

    Ok(reader)
}

async fn fetch_segment_bytes(
    cfg: &NntpConfig,
    message_id: &str,
) -> Result<Vec<u8>, String> {
    let mut reader = nntp_connect_and_auth(cfg).await?;
    let cmd = format!("BODY <{}>\r\n", message_id);
    reader
        .get_mut()
        .write_all(cmd.as_bytes())
        .await
        .map_err(|e| format!("NNTP BODY write failed: {}", e))?;

    let mut status = String::new();
    reader
        .read_line(&mut status)
        .await
        .map_err(|e| format!("NNTP BODY status failed: {}", e))?;
    if !status.starts_with("222") {
        return Err(format!("Article not found ({}): {}", message_id, status.trim()));
    }

    let mut lines: Vec<Vec<u8>> = Vec::new();
    loop {
        let mut line = Vec::new();
        let n = reader
            .read_until(b'\n', &mut line)
            .await
            .map_err(|e| format!("NNTP article read failed: {}", e))?;
        if n == 0 {
            break;
        }
        if line == b".\r\n" || line == b".\n" {
            break;
        }
        lines.push(line);
    }

    let _ = reader.get_mut().write_all(b"QUIT\r\n").await;
    Ok(decode_yenc(&lines))
}

#[tauri::command]
pub async fn usenet_test_connection(config: NntpConfig) -> Result<bool, String> {
    let mut reader = nntp_connect_and_auth(&config).await?;
    let _ = reader.get_mut().write_all(b"QUIT\r\n").await;
    Ok(true)
}

#[tauri::command]
pub async fn usenet_tune_connections(
    config: NntpConfig,
    max_probe: Option<u8>,
) -> Result<u8, String> {
    let limit = max_probe.unwrap_or(12).clamp(1, 32);
    let mut conns = Vec::with_capacity(limit as usize);
    let mut last_err = None;
    for _ in 0..limit {
        match nntp_connect_and_auth(&config).await {
            Ok(reader) => conns.push(reader),
            Err(e) => {
                last_err = Some(e);
                break;
            }
        }
    }
    let count = conns.len() as u8;
    for mut reader in conns {
        let _ = reader.get_mut().write_all(b"QUIT\r\n").await;
    }
    if count == 0 {
        return Err(last_err.unwrap_or_else(|| "NNTP connection tuning failed".to_string()));
    }
    Ok(count)
}

#[tauri::command]
pub async fn usenet_open_nzb_session(
    config: NntpConfig,
    nzb_xml: String,
) -> Result<UsenetSessionInfo, String> {
    let files = parse_nzb(&nzb_xml)?;
    let chosen = files
        .iter()
        .filter(|f| is_media_filename(&f.filename))
        .max_by_key(|f| f.total_bytes)
        .cloned()
        .or_else(|| files.into_iter().max_by_key(|f| f.total_bytes))
        .ok_or_else(|| "No streamable files found in NZB".to_string())?;

    let session_id = uuid::Uuid::new_v4().to_string();
    let info = UsenetSessionInfo {
        session_id: session_id.clone(),
        filename: chosen.filename.clone(),
        total_bytes: chosen.total_bytes,
        segment_count: chosen.segments.len(),
        stream_path: format!("/api/usenet/stream/{}", session_id),
    };

    let session = UsenetSession {
        config,
        file: chosen,
        article_cache: Arc::new(Mutex::new(HashMap::new())),
    };
    sessions().lock().unwrap().insert(session_id, session);
    Ok(info)
}

#[tauri::command]
pub fn usenet_close_session(session_id: String) -> bool {
    sessions().lock().unwrap().remove(&session_id).is_some()
}

fn parse_range_header(headers: &HeaderMap, total: u64) -> Option<(u64, u64)> {
    let raw = headers.get(header::RANGE)?.to_str().ok()?;
    let spec = raw.strip_prefix("bytes=")?;
    let (s_str, e_str) = spec.split_once('-')?;
    let start = s_str.trim().parse::<u64>().ok()?;
    let end = if e_str.trim().is_empty() {
        total.saturating_sub(1)
    } else {
        e_str.trim().parse::<u64>().ok()?.min(total.saturating_sub(1))
    };
    if start > end || start >= total {
        None
    } else {
        Some((start, end))
    }
}

pub async fn stream_http_handler(
    Path(session_id): Path<String>,
    headers: HeaderMap,
) -> Response<Body> {
    let session = {
        let guard = sessions().lock().unwrap();
        guard.get(&session_id).cloned()
    };
    let Some(session) = session else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("Usenet session not found"))
            .unwrap();
    };

    let total = session.file.total_bytes;
    if total == 0 {
        return Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .body(Body::from("Empty NZB file"))
            .unwrap();
    }

    let (range_start, range_end, is_partial) = match parse_range_header(&headers, total) {
        Some((s, e)) => (s, e.min(s.saturating_add(2 * 1024 * 1024 - 1)), true),
        None => (0, total.saturating_sub(1).min(2 * 1024 * 1024 - 1), false),
    };

    let mut out = Vec::new();
    for seg in &session.file.segments {
        if seg.end_offset <= range_start || seg.start_offset > range_end {
            continue;
        }
        let cached = {
            session
                .article_cache
                .lock()
                .unwrap()
                .get(&seg.number)
                .cloned()
        };
        let bytes = match cached {
            Some(b) => b,
            None => match fetch_segment_bytes(&session.config, &seg.message_id).await {
                Ok(b) => {
                    let mut cache = session.article_cache.lock().unwrap();
                    if cache.len() > 32 {
                        cache.clear();
                    }
                    cache.insert(seg.number, b.clone());
                    b
                }
                Err(e) => {
                    return Response::builder()
                        .status(StatusCode::BAD_GATEWAY)
                        .body(Body::from(e))
                        .unwrap();
                }
            },
        };
        let seg_slice_start = range_start.saturating_sub(seg.start_offset) as usize;
        let seg_slice_end = ((range_end - seg.start_offset) + 1).min(bytes.len() as u64) as usize;
        if seg_slice_start < seg_slice_end && seg_slice_end <= bytes.len() {
            out.extend_from_slice(&bytes[seg_slice_start..seg_slice_end]);
        }
    }

    let actual_end = range_start.saturating_add(out.len().saturating_sub(1) as u64);
    let mut builder = Response::builder()
        .status(if is_partial {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_TYPE, "video/x-matroska")
        .header(header::CONTENT_LENGTH, out.len().to_string());

    if is_partial {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {}-{}/{}", range_start, actual_end, total),
        );
    }

    builder.body(Body::from(out)).unwrap()
}
