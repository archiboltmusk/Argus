use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IptvChannel {
    pub id: String,
    pub name: String,
    pub url: String,
    pub group: String,
    pub logo: Option<String>,
    pub tvg_id: Option<String>,
}

fn extract_attr(line: &str, key: &str) -> Option<String> {
    let pattern = format!("{key}=\"");
    let start = line.find(&pattern)? + pattern.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    let val = rest[..end].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

pub fn parse_m3u(input: &str) -> Vec<IptvChannel> {
    let mut channels = Vec::new();
    let mut pending_meta: Option<(String, String, Option<String>, Option<String>)> = None;

    for raw_line in input.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with("#EXTM3U") {
            continue;
        }
        if line.starts_with("#EXTINF:") {
            let tvg_id = extract_attr(line, "tvg-id");
            let tvg_name = extract_attr(line, "tvg-name");
            let logo = extract_attr(line, "tvg-logo");
            let group = extract_attr(line, "group-title").unwrap_or_else(|| "Live TV".to_string());
            let display_name = line
                .rsplit_once(',')
                .map(|(_, n)| n.trim().to_string())
                .filter(|n| !n.is_empty())
                .or(tvg_name)
                .unwrap_or_else(|| "Channel".to_string());
            pending_meta = Some((display_name, group, logo, tvg_id));
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if line.starts_with("http://") || line.starts_with("https://") || line.starts_with("rtsp://") {
            let (name, group, logo, tvg_id) = pending_meta.take().unwrap_or_else(|| {
                ("Live Stream".to_string(), "Live TV".to_string(), None, None)
            });
            let id = tvg_id
                .clone()
                .unwrap_or_else(|| format!("iptv-{}", channels.len() + 1));
            channels.push(IptvChannel {
                id,
                name,
                url: line.to_string(),
                group,
                logo,
                tvg_id,
            });
        }
    }

    channels
}
