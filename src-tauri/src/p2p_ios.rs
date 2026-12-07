//! iOS and iPadOS tuning for the librqbit P2P session.
//!
//! Pure policy. No `tauri` import, no global state, no I/O. Every value here is
//! a function of its arguments, so the module compiles and unit tests cleanly.
//!
//! `lib.rs` declares the module behind `#[cfg(target_os = "ios")]`.

use std::collections::HashSet;
use std::num::NonZeroU32;
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::time::Duration;

use librqbit::dht::PersistentDhtConfig;
use librqbit::limits::LimitsConfig;
use librqbit::{PeerConnectionOptions, SessionOptions, SessionPersistenceConfig};

/// Matches the directory name desktop and Android use under their own root.
pub const ENGINE_SUBDIR: &str = "engine";

/// Inbound listen range, identical to desktop and Android.
pub const LISTEN_PORT_RANGE: Range<u16> = 16881..16931;

/// Cap DHT fan-out to 100 qps on iOS/iPadOS so home router NAT tables are not
/// exhausted and mobile thermal/battery budgets stay bounded.
pub const DHT_QUERIES_PER_SECOND: &str = "100";

/// Cap upload rate to 512 KiB/s on iOS/iPadOS so half-duplex Wi-Fi / cellular
/// links keep headroom for active video streaming.
pub const MAX_UPLOAD_BPS: u32 = 512 * 1024;

const PEER_CONNECT_TIMEOUT: Duration = Duration::from_secs(4);
const PEER_READ_WRITE_TIMEOUT: Duration = Duration::from_secs(10);

/// Resolve the P2P engine directory under `app_data_dir()` (`Library/Application
/// Support/<bundleId>`) rather than `Caches` or `tmp`, which iOS purges under
/// storage pressure mid-stream.
pub fn engine_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(ENGINE_SUBDIR)
}

/// Session-level peer defaults for iOS/iPadOS.
pub fn peer_opts() -> PeerConnectionOptions {
    PeerConnectionOptions {
        connect_timeout: Some(PEER_CONNECT_TIMEOUT),
        read_write_timeout: Some(PEER_READ_WRITE_TIMEOUT),
        keep_alive_interval: None,
    }
}

/// iOS/iPadOS counterpart to `torrent_engine::new_session`'s `SessionOptions`.
pub fn session_options(
    dir: &Path,
    full: bool,
    dht: bool,
    persist_dht: bool,
    trackers: HashSet<url::Url>,
) -> SessionOptions {
    SessionOptions {
        fastresume: true,
        persistence: Some(SessionPersistenceConfig::Json {
            folder: Some(dir.to_path_buf()),
        }),
        disable_dht: !dht,
        disable_dht_persistence: !persist_dht,
        dht_config: persist_dht.then(|| PersistentDhtConfig {
            config_filename: Some(dir.join("dht.json")),
            dump_interval: None,
        }),
        trackers,
        listen_port_range: full.then(|| LISTEN_PORT_RANGE),
        enable_upnp_port_forwarding: full,
        peer_opts: Some(peer_opts()),
        ratelimits: LimitsConfig {
            upload_bps: NonZeroU32::new(MAX_UPLOAD_BPS),
            download_bps: None,
        },
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir() -> PathBuf {
        PathBuf::from("/var/mobile/Containers/Data/Application/ARGUS/Library/Application Support/app.argus.mobile.ios/engine")
    }

    #[test]
    fn engine_root_uses_app_data_dir() {
        let base = Path::new("/var/mobile/Library/Application Support/app.argus.mobile.ios");
        assert_eq!(engine_root(base), base.join("engine"));
    }

    #[test]
    fn session_options_pins_dht_file_and_upload_cap() {
        let opts = session_options(&dir(), true, true, true, HashSet::new());
        assert_eq!(
            opts.dht_config.and_then(|d| d.config_filename),
            Some(dir().join("dht.json"))
        );
        assert_eq!(opts.ratelimits.upload_bps, NonZeroU32::new(MAX_UPLOAD_BPS));
        assert_eq!(DHT_QUERIES_PER_SECOND, "100");
    }
}
