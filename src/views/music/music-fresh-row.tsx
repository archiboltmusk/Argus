import { MusicCatalogRow } from "@/components/music/music-catalog-row";
import { useT } from "@/lib/i18n";
import type { MusicData } from "./use-music-data";
import { localRow, trackItem, type MusicBandContext } from "./music-band-types";

export function MusicFreshRow({
  title,
  data,
  onOpen,
}: {
  title: string;
  data: Pick<MusicData, "fresh" | "freshStatus" | "reloadFresh">;
  onOpen: MusicBandContext["openItem"];
}) {
  const t = useT();
  const items = data.fresh.map(trackItem);
  const subtitle = t("music.row.freshSubtitle");
  // Keep playable results on screen while another artist is loading or unavailable.
  if (items.length || data.freshStatus === "loading") {
    return (
      <MusicCatalogRow
        row={localRow("fresh", title, subtitle, "trackGrid", items)}
        status={items.length ? "ready" : "loading"}
        count={9}
        onOpen={(item) => onOpen(item, items)}
      />
    );
  }
  return null;
}
