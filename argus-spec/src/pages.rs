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
    Notice {
        id: String,
        title: String,
        message: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageSpec {
    pub contract_version: String,
    pub page_id: PageId,
    pub title: String,
    pub size_class: SizeClass,
    pub nav_container: NavContainer,
    pub safe_inset: SafeInset,
    pub sections: Vec<PageSection>,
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
    PageSpec {
        contract_version: CONTRACT_VERSION.to_string(),
        page_id,
        title: page_id.title().to_string(),
        size_class,
        nav_container: NavContainer::for_size_class(size_class),
        safe_inset: SafeInset::for_platform(platform),
        sections: vec![PageSection::Notice {
            id: format!("{:?}-ready", page_id).to_lowercase(),
            title: page_id.title().to_string(),
            message: "Bound to argus-core PageSpec v1.0.0".to_string(),
        }],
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
            }
        }
    }
}
