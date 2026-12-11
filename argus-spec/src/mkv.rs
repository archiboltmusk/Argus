use serde::{Deserialize, Serialize};

use crate::TargetPlatform;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VideoCodec {
    H264,
    Hevc,
    Av1,
    Vp9,
    H264Hi10p,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HdrFormat {
    Sdr,
    Hdr10,
    Hdr10Plus,
    DolbyVisionP5,
    DolbyVisionP7,
    DolbyVisionP8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioCodec {
    Aac,
    Ac3,
    Eac3,
    Eac3Joc,
    Dts,
    DtsHdMa,
    TrueHd,
    TrueHdAtmos,
    Flac,
    Opus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleFormat {
    None,
    Srt,
    WebVtt,
    AssSsa,
    Pgs,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MkvProbe {
    pub video_codec: VideoCodec,
    pub hdr_format: HdrFormat,
    pub audio_codec: AudioCodec,
    pub subtitle_format: SubtitleFormat,
    pub is_vfr: bool,
    pub apple_hardware_av1: bool,
    pub hdmi_avr_passthrough: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackRoute {
    AetherFmp4HlsNative { strip_dv_el_to_p8: bool, software_audio_lpcm: bool },
    AetherSoftwareRenderer { reason: String },
    Media3NativeMkv { ffmpeg_audio_decode: bool, passthrough_bitstream: bool },
    LibmpvNative { hdr_tone_mapping: bool, libass_enabled: bool },
    WebTvNativeMkv { player: String },
    CompanionHlsAudioTranscode { preserve_video: bool, transcode_video: bool },
    RokuServerHlsTranscode { force_cfr: bool },
}

pub fn resolve_mkv_route(platform: TargetPlatform, probe: &MkvProbe) -> PlaybackRoute {
    match platform {
        TargetPlatform::Iphone | TargetPlatform::Ipad | TargetPlatform::AppleTvos => {
            let needs_sw_video = matches!(probe.video_codec, VideoCodec::Vp9 | VideoCodec::H264Hi10p)
                || (probe.video_codec == VideoCodec::Av1 && !probe.apple_hardware_av1);
            if needs_sw_video {
                return PlaybackRoute::AetherSoftwareRenderer {
                    reason: format!("{:?} requires dav1d/libavcodec decode", probe.video_codec),
                };
            }
            let software_audio_lpcm = matches!(
                probe.audio_codec,
                AudioCodec::Dts | AudioCodec::DtsHdMa | AudioCodec::TrueHd | AudioCodec::TrueHdAtmos
            );
            PlaybackRoute::AetherFmp4HlsNative {
                strip_dv_el_to_p8: probe.hdr_format == HdrFormat::DolbyVisionP7,
                software_audio_lpcm,
            }
        }
        TargetPlatform::AndroidPhone
        | TargetPlatform::AndroidTablet
        | TargetPlatform::AndroidTv
        | TargetPlatform::Projector => {
            let needs_ffmpeg_audio = matches!(
                probe.audio_codec,
                AudioCodec::Dts | AudioCodec::DtsHdMa | AudioCodec::TrueHd | AudioCodec::TrueHdAtmos
            );
            let passthrough_bitstream = needs_ffmpeg_audio && probe.hdmi_avr_passthrough;
            PlaybackRoute::Media3NativeMkv {
                ffmpeg_audio_decode: needs_ffmpeg_audio && !passthrough_bitstream,
                passthrough_bitstream,
            }
        }
        TargetPlatform::Pc => PlaybackRoute::LibmpvNative {
            hdr_tone_mapping: probe.hdr_format != HdrFormat::Sdr,
            libass_enabled: probe.subtitle_format == SubtitleFormat::AssSsa,
        },
        TargetPlatform::SamsungTizen | TargetPlatform::LgWebos => {
            let unsupported_audio = matches!(
                probe.audio_codec,
                AudioCodec::Dts | AudioCodec::DtsHdMa | AudioCodec::TrueHd | AudioCodec::TrueHdAtmos
            );
            let unsupported_sub = matches!(probe.subtitle_format, SubtitleFormat::Pgs | SubtitleFormat::AssSsa);
            if unsupported_audio || unsupported_sub {
                PlaybackRoute::CompanionHlsAudioTranscode {
                    preserve_video: true,
                    transcode_video: false,
                }
            } else {
                let player = if platform == TargetPlatform::SamsungTizen {
                    "webapis.avplay"
                } else {
                    "webos_native_video"
                };
                PlaybackRoute::WebTvNativeMkv {
                    player: player.to_string(),
                }
            }
        }
        TargetPlatform::Roku => {
            let native_audio = matches!(
                probe.audio_codec,
                AudioCodec::Aac | AudioCodec::Ac3 | AudioCodec::Eac3
            );
            let native_sub = matches!(
                probe.subtitle_format,
                SubtitleFormat::None | SubtitleFormat::Srt | SubtitleFormat::WebVtt
            );
            if native_audio && native_sub && !probe.is_vfr && probe.hdr_format != HdrFormat::DolbyVisionP7 {
                PlaybackRoute::WebTvNativeMkv {
                    player: "roku_video_node".to_string(),
                }
            } else {
                PlaybackRoute::RokuServerHlsTranscode {
                    force_cfr: probe.is_vfr,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apple_strips_dv_p7_and_decodes_dts_hd() {
        let probe = MkvProbe {
            video_codec: VideoCodec::Hevc,
            hdr_format: HdrFormat::DolbyVisionP7,
            audio_codec: AudioCodec::DtsHdMa,
            subtitle_format: SubtitleFormat::AssSsa,
            is_vfr: true,
            apple_hardware_av1: false,
            hdmi_avr_passthrough: false,
        };
        assert_eq!(
            resolve_mkv_route(TargetPlatform::AppleTvos, &probe),
            PlaybackRoute::AetherFmp4HlsNative {
                strip_dv_el_to_p8: true,
                software_audio_lpcm: true,
            }
        );
    }

    #[test]
    fn tizen_falls_back_to_audio_only_hls_for_truehd() {
        let probe = MkvProbe {
            video_codec: VideoCodec::Hevc,
            hdr_format: HdrFormat::Hdr10,
            audio_codec: AudioCodec::TrueHdAtmos,
            subtitle_format: SubtitleFormat::Srt,
            is_vfr: false,
            apple_hardware_av1: false,
            hdmi_avr_passthrough: false,
        };
        assert_eq!(
            resolve_mkv_route(TargetPlatform::SamsungTizen, &probe),
            PlaybackRoute::CompanionHlsAudioTranscode {
                preserve_video: true,
                transcode_video: false,
            }
        );
    }
}
