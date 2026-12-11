use serde::{Deserialize, Serialize};

use crate::{NavContainer, SafeInset, SizeClass, TargetPlatform, CONTRACT_VERSION};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PageId {
    Home,
    Discover,
    Search,
    Library,
    Detail,
    Player,
    Music,
    Reading,
    Games,
    Downloads,
    Profiles,
    Settings,
    DeviceLink,
}

impl PageId {
    pub const ALL: [PageId; 13] = [
        PageId::Home,
        PageId::Discover,
        PageId::Search,
        PageId::Library,
        PageId::Detail,
        PageId::Player,
        PageId::Music,
        PageId::Reading,
        PageId::Games,
        PageId::Downloads,
        PageId::Profiles,
        PageId::Settings,
        PageId::DeviceLink,
    ];

    pub fn title(self) -> &'static str {
        match self {
            Self::Home => "Home",
            Self::Discover => "Discover",
            Self::Search => "Search",
            Self::Library => "Library",
            Self::Detail => "Detail",
            Self::Player => "Player",
            Self::Music => "Music",
            Self::Reading => "Reading",
            Self::Games => "Games",
            Self::Downloads => "Downloads",
            Self::Profiles => "Profiles",
            Self::Settings => "Settings",
            Self::DeviceLink => "Device Link",
        }
    }

    pub fn icon(self) -> &'static str {
        match self {
            Self::Home => "home",
            Self::Discover => "compass",
            Self::Search => "search",
            Self::Library => "library",
            Self::Detail => "film",
            Self::Player => "play",
            Self::Music => "music",
            Self::Reading => "book-open",
            Self::Games => "gamepad-2",
            Self::Downloads => "download",
            Self::Profiles => "users",
            Self::Settings => "settings",
            Self::DeviceLink => "cast",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PosterAspect {
    Poster2x3,
    Square1x1,
    Backdrop16x9,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaCard {
    pub id: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub artwork_url: Option<String>,
    pub aspect: PosterAspect,
    pub progress_ratio: Option<f32>,
    pub badge: Option<String>,
    pub action_route: PageId,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackRow {
    pub id: String,
    pub number: u32,
    pub title: String,
    pub artist: String,
    pub duration_label: String,
    pub lossless_badge: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingRow {
    pub id: String,
    pub label: String,
    pub value: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PageSection {
    Hero {
        id: String,
        title: String,
        subtitle: String,
        backdrop_url: Option<String>,
        primary_cta: String,
        secondary_cta: Option<String>,
    },
    Rail {
        id: String,
        title: String,
        aspect: PosterAspect,
        items: Vec<MediaCard>,
    },
    Grid {
        id: String,
        title: String,
        aspect: PosterAspect,
        items: Vec<MediaCard>,
    },
    DetailHeader {
        id: String,
        title: String,
        meta_line: String,
        synopsis: String,
        primary_cta: String,
        secondary_cta: Option<String>,
    },
    TrackList {
        id: String,
        title: String,
        tracks: Vec<TrackRow>,
    },
    ReaderCanvas {
        id: String,
        title: String,
        chapter_label: String,
        tone_mode: String,
        preload_percent: u8,
    },
    PlayerSurface {
        id: String,
        title: String,
        engine_label: String,
        sub_offset_ms: i32,
        intro_skip_ready: bool,
    },
    DownloadQueue {
        id: String,
        used_gb: f32,
        quota_gb: f32,
        items: Vec<MediaCard>,
    },
    ProfileGrid {
        id: String,
        active_profile_id: String,
        items: Vec<MediaCard>,
    },
    SettingsGroup {
        id: String,
        title: String,
        rows: Vec<SettingRow>,
    },
    DevicePairCard {
        id: String,
        title: String,
        pair_code: String,
        lan_host: String,
    },
    Notice {
        id: String,
        title: String,
        message: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NavItem {
    pub page_id: PageId,
    pub label: String,
    pub icon: String,
    pub primary_bar: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageSpec {
    pub contract_version: String,
    pub page_id: PageId,
    pub title: String,
    pub size_class: SizeClass,
    pub nav_container: NavContainer,
    pub safe_inset: SafeInset,
    pub nav_items: Vec<NavItem>,
    pub sections: Vec<PageSection>,
}

fn default_nav_items() -> Vec<NavItem> {
    PageId::ALL
        .iter()
        .map(|&p| NavItem {
            page_id: p,
            label: p.title().to_string(),
            icon: p.icon().to_string(),
            primary_bar: matches!(
                p,
                PageId::Home | PageId::Discover | PageId::Library | PageId::Search
            ),
        })
        .collect()
}

pub fn build_skeleton_page(page_id: PageId, platform: TargetPlatform, width_dp: u32) -> PageSpec {
    let is_tv = matches!(
        platform,
        TargetPlatform::AndroidTv
            | TargetPlatform::AppleTvos
            | TargetPlatform::SamsungTizen
            | TargetPlatform::LgWebos
            | TargetPlatform::Roku
            | TargetPlatform::Projector
    );
    let size_class = SizeClass::from_width_dp(width_dp, is_tv);

    let sections = match page_id {
        PageId::Home => vec![
            PageSection::Hero {
                id: "home-hero".into(),
                title: "Featured Cinema".into(),
                subtitle: "Ready for native MKV playback and synced progress.".into(),
                backdrop_url: None,
                primary_cta: "Resume".into(),
                secondary_cta: Some("Details".into()),
            },
            PageSection::Rail {
                id: "continue-watching".into(),
                title: "Continue Watching".into(),
                aspect: PosterAspect::Backdrop16x9,
                items: vec![],
            },
        ],
        PageId::Discover | PageId::Search | PageId::Library | PageId::Games => {
            vec![PageSection::Grid {
                id: format!("{:?}-grid", page_id).to_lowercase(),
                title: page_id.title().to_string(),
                aspect: if page_id == PageId::Games {
                    PosterAspect::Backdrop16x9
                } else {
                    PosterAspect::Poster2x3
                },
                items: vec![],
            }]
        }
        PageId::Detail => vec![PageSection::DetailHeader {
            id: "detail-header".into(),
            title: "Media Detail".into(),
            meta_line: "4K · MKV · Atmos".into(),
            synopsis: "Select a source or resume playback.".into(),
            primary_cta: "Play".into(),
            secondary_cta: Some("Download".into()),
        }],
        PageId::Player => vec![PageSection::PlayerSurface {
            id: "player-surface".into(),
            title: "Active Playback".into(),
            engine_label: "Native Engine".into(),
            sub_offset_ms: 0,
            intro_skip_ready: false,
        }],
        PageId::Music => vec![PageSection::TrackList {
            id: "music-queue".into(),
            title: "Lossless Deck".into(),
            tracks: vec![],
        }],
        PageId::Reading => vec![PageSection::ReaderCanvas {
            id: "reader-canvas".into(),
            title: "Manga & EPUB Hub".into(),
            chapter_label: "Chapter 1".into(),
            tone_mode: "original".into(),
            preload_percent: 70,
        }],
        PageId::Downloads => vec![PageSection::DownloadQueue {
            id: "download-queue".into(),
            used_gb: 0.0,
            quota_gb: 32.0,
            items: vec![],
        }],
        PageId::Profiles => vec![PageSection::ProfileGrid {
            id: "profiles-grid".into(),
            active_profile_id: "default".into(),
            items: vec![],
        }],
        PageId::Settings => vec![PageSection::SettingsGroup {
            id: "settings-core".into(),
            title: "Playback & Sync".into(),
            rows: vec![SettingRow {
                id: "engine".into(),
                label: "MKV Engine".into(),
                value: "Auto (Native)".into(),
                kind: "select".into(),
            }],
        }],
        PageId::DeviceLink => vec![PageSection::DevicePairCard {
            id: "device-pair".into(),
            title: "TV Push & Cast".into(),
            pair_code: "ARGUS".into(),
            lan_host: "argus.local:4173".into(),
        }],
    };

    PageSpec {
        contract_version: CONTRACT_VERSION.to_string(),
        page_id,
        title: page_id.title().to_string(),
        size_class,
        nav_container: NavContainer::for_size_class(size_class),
        safe_inset: SafeInset::for_platform(platform),
        nav_items: default_nav_items(),
        sections,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_13_canonical_pages_build_for_every_target() {
        let targets = [
            (TargetPlatform::Iphone, 390),
            (TargetPlatform::Ipad, 1024),
            (TargetPlatform::AndroidPhone, 412),
            (TargetPlatform::AndroidTablet, 768),
            (TargetPlatform::AndroidTv, 1920),
            (TargetPlatform::AppleTvos, 1920),
            (TargetPlatform::SamsungTizen, 1920),
            (TargetPlatform::LgWebos, 1920),
            (TargetPlatform::Roku, 1920),
            (TargetPlatform::Pc, 1440),
            (TargetPlatform::Projector, 1920),
        ];
        for (platform, width) in targets {
            for page in PageId::ALL {
                let spec = build_skeleton_page(page, platform, width);
                assert_eq!(spec.contract_version, CONTRACT_VERSION);
                assert_eq!(spec.page_id, page);
                assert_eq!(spec.nav_items.len(), 13);
            }
        }
    }
}
