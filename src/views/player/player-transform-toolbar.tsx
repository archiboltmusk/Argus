import { buildHandoffShareUrl } from "@/lib/lan-handoff";
import { getPlaybackPosition } from "@/lib/player/playback-clock";
import { useT } from "@/lib/i18n";
import type { PlayerSrc } from "@/lib/view";

export type VideoTransformState = {
  flipH: boolean;
  rotate: 0 | 90 | 180 | 270;
};

export function PlayerTransformToolbar({
  src,
  liveUrl,
  durationSec,
  videoTransform,
  onChangeTransform,
  isZoomed,
  onResetZoom,
  onToast,
}: {
  src: PlayerSrc;
  liveUrl: string;
  durationSec: number;
  videoTransform: VideoTransformState;
  onChangeTransform: (updater: (prev: VideoTransformState) => VideoTransformState) => void;
  isZoomed?: boolean;
  onResetZoom?: () => void;
  onToast: (kind: "ok" | "error", text: string) => void;
}) {
  const t = useT();

  return (
    <div className="pointer-events-auto fixed end-5 top-20 z-[120] flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11.5px] font-semibold text-white/90 backdrop-blur-md">
      <button
        type="button"
        onClick={() => onChangeTransform((prev) => ({ ...prev, flipH: !prev.flipH }))}
        title="Mirror / Flip horizontally"
        className={`rounded-full px-2.5 py-1 transition-colors ${
          videoTransform.flipH ? "bg-accent text-accent-contrast" : "hover:bg-white/15"
        }`}
      >
        Mirror
      </button>
      <button
        type="button"
        onClick={() =>
          onChangeTransform((prev) => ({
            ...prev,
            rotate: ((prev.rotate + 90) % 360) as 0 | 90 | 180 | 270,
          }))
        }
        title="Rotate 90°"
        className={`rounded-full px-2.5 py-1 transition-colors ${
          videoTransform.rotate !== 0 ? "bg-accent text-accent-contrast" : "hover:bg-white/15"
        }`}
      >
        {videoTransform.rotate !== 0 ? `${videoTransform.rotate}°` : "Rotate"}
      </button>
      {isZoomed && onResetZoom && (
        <button
          type="button"
          onClick={onResetZoom}
          title="Reset pinch zoom"
          className="rounded-full bg-accent px-2.5 py-1 text-accent-contrast transition-colors"
        >
          1×
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          const url = buildHandoffShareUrl({
            title: src.title ?? src.meta.name,
            streamUrl: liveUrl,
            positionMs: Math.max(0, Math.round(getPlaybackPosition() * 1000)),
            durationMs: durationSec > 0 ? Math.round(durationSec * 1000) : undefined,
            metaId: src.meta.id,
            season: src.episode?.season,
            episode: src.episode?.episode,
            timestamp: Date.now(),
          });
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(url).then(
              () => onToast("ok", t("Handoff link copied")),
              () => onToast("error", t("Couldn't copy handoff link")),
            );
          } else {
            onToast("error", t("Clipboard unavailable"));
          }
        }}
        title={t("Copy handoff link to resume on another device")}
        className="rounded-full px-2.5 py-1 transition-colors hover:bg-white/15"
      >
        {t("Handoff")}
      </button>
    </div>
  );
}
