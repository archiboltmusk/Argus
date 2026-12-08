import { MusicCoverCard } from "./music-cover-card";
import { useMusicItemMenu } from "./music-item-menu";
import { useMusicCatalogPlayback } from "./use-music-catalog-playback";
import { MusicSectionEmpty, MusicSectionError, MusicSectionHead } from "./music-track-grid";
import { MusicServiceLogo } from "./music-service-logo";
import { Row } from "@/components/row";
import { useT } from "@/lib/i18n";
import type { MusicCatalogItem, MusicTrack } from "@/lib/music/types";

export function MusicDiscoveryChartRow({
  tracks,
  positions,
  loading,
  error,
  onRetry,
  onOpen,
  genreId = 0,
  title,
  source = "Deezer",
  sourceLogo,
  rowId,
}: {
  tracks: MusicTrack[];
  positions: (number | null)[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  genreId?: number;
  onOpen: (item: MusicCatalogItem, siblings: MusicCatalogItem[]) => void;
  title?: string;
  source?: string;
  sourceLogo?: string;
  rowId?: string;
}) {
  const t = useT();
  const playback = useMusicCatalogPlayback();
  const items: MusicCatalogItem[] = tracks.map((track) => ({ ...track, kind: "track" }));
  const itemMenu = useMusicItemMenu({
    onOpen: (item) => onOpen(item, items),
    onPlay: (item) => {
      void playback.play(item, items);
    },
  });
  const heading = title ?? t("music.row.charts");
  const sourceLabel = (
    <span className="inline-flex items-center gap-2">
      {sourceLogo && <MusicServiceLogo source={sourceLogo} size={16} />}
      <span>{source}</span>
    </span>
  );
  const head = (
    <span className="flex flex-col gap-1">
      <span className="text-[20px] font-semibold tracking-tight text-ink">{heading}</span>
      <span className="text-[13px] text-ink-muted">{sourceLabel}</span>
    </span>
  );
  if (error || (!loading && !items.length))
    return (
      <section className="flex flex-col gap-4">
        <MusicSectionHead title={heading} subtitle={sourceLabel} />
        {error ? <MusicSectionError onRetry={onRetry} /> : <MusicSectionEmpty />}
      </section>
    );
  return (
    <>
      <Row
        title={head}
        shape="square"
        min={160}
        scrollKey={rowId ?? `music-discovery-chart:${genreId}`}
      >
        {loading
          ? Array.from({ length: 8 }, (_, index) => (
              <div
                key={index}
                className="aspect-square rounded-md bg-elevated/40"
                aria-hidden="true"
              />
            ))
          : items.map((item, index) => (
              <div key={item.id} className="music-discovery-chart-card">
                <MusicCoverCard
                  item={item}
                  badge={null}
                  onOpen={() => onOpen(item, items)}
                  onPlay={() => {
                    void playback.play(item, items);
                  }}
                  playing={
                    playback.pending?.id === item.id &&
                    playback.pending?.connectorId === item.connectorId
                  }
                  onMenu={itemMenu.openFor(item, index)}
                />
                {positions[index] !== null && positions[index] !== undefined && (
                  <span className="music-discovery-chart-rank">
                    {String(positions[index]).padStart(2, "0")}
                  </span>
                )}
              </div>
            ))}
      </Row>
      {itemMenu.menu}
      {playback.error && (
        <p role="alert" className="text-[13px] text-ink-muted">
          {playback.error}
        </p>
      )}
    </>
  );
}
