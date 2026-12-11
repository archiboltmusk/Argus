pub mod mkv;
pub mod pages;

use serde::{Deserialize, Serialize};

pub const CONTRACT_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TargetPlatform {
    Iphone,
    Ipad,
    AndroidPhone,
    AndroidTablet,
    AndroidTv,
    AppleTvos,
    SamsungTizen,
    LgWebos,
    Roku,
    Pc,
    Projector,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SizeClass {
    Compact,
    Medium,
    Expanded,
    TenFoot,
}

impl SizeClass {
    pub fn from_width_dp(width_dp: u32, is_tv: bool) -> Self {
        if is_tv || width_dp >= 1280 {
            Self::TenFoot
        } else if width_dp >= 840 {
            Self::Expanded
        } else if width_dp >= 600 {
            Self::Medium
        } else {
            Self::Compact
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SafeInset {
    pub top: u16,
    pub bottom: u16,
    pub left: u16,
    pub right: u16,
}

impl SafeInset {
    pub fn for_platform(platform: TargetPlatform) -> Self {
        match platform {
            TargetPlatform::AppleTvos => Self { top: 60, bottom: 60, left: 80, right: 80 },
            TargetPlatform::AndroidTv | TargetPlatform::Projector => {
                Self { top: 27, bottom: 27, left: 48, right: 48 }
            }
            TargetPlatform::SamsungTizen | TargetPlatform::LgWebos | TargetPlatform::Roku => {
                Self { top: 54, bottom: 54, left: 96, right: 96 }
            }
            TargetPlatform::Iphone | TargetPlatform::AndroidPhone => {
                Self { top: 0, bottom: 0, left: 16, right: 16 }
            }
            TargetPlatform::Ipad | TargetPlatform::AndroidTablet | TargetPlatform::Pc => {
                Self { top: 0, bottom: 0, left: 24, right: 24 }
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NavContainer {
    BottomBar,
    CollapsibleRail,
    PersistentSidebar,
    AutoCollapsingFocusRail,
}

impl NavContainer {
    pub fn for_size_class(size_class: SizeClass) -> Self {
        match size_class {
            SizeClass::Compact => Self::BottomBar,
            SizeClass::Medium => Self::CollapsibleRail,
            SizeClass::Expanded => Self::PersistentSidebar,
            SizeClass::TenFoot => Self::AutoCollapsingFocusRail,
        }
    }
}
