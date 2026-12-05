import { Bookmark, Check } from "lucide-react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { useT } from "@/lib/i18n";
import { detailEditionTarget } from "@/lib/games/detail-edition";
import { ROM_PLATFORMS, ROM_PLATFORM_IDS } from "@/lib/games/rom-discovery";
import { releasedOn } from "@/lib/games/release-data";
import type { AtlasGame } from "@/lib/games/igdb-data";
import type { GameSummary } from "@/lib/games/types";
import { GameArt } from "./game-art";
import { useGameAccess } from "./game-access";
import { RatingMark } from "./game-discovery-ratings";

export function RomScore({ game }: { game: AtlasGame }) {
  const t = useT(), value = game.userRating ?? game.rating, count = game.userRating !== undefined ? game.userRatingCount : game.ratingCount;
  if (value === undefined) return null;
  return <HoverTooltip label={t(game.userRating !== undefined ? "games.roms.playerScore" : "games.roms.combinedScore", { count: count ?? 0 })} mark={<RatingMark source="igdb-users"/>} arrow>
    <span className="games-rom-score" dir="ltr" data-tone={value >= 75 ? "good" : value >= 50 ? "mixed" : "low"} tabIndex={0} aria-label={`${Math.round(value)}/100 · IGDB`}>{Math.round(value)}<small>/100</small></span>
  </HoverTooltip>;
}

export function RomCard({ game, open, platform, landscape }: { landscape?: boolean; game: AtlasGame; platform?: number; open: (game: GameSummary) => void }) {
  const { saved, save } = useGameAccess(), t = useT(), selected = saved.some(item => item.id === game.id);
  const release = game.releaseHistory?.find(item => releasedOn([item], platform ? [platform] : ROM_PLATFORM_IDS));
  const system = ROM_PLATFORMS.find(item => item.id === (platform ?? release?.platform.id)) ?? ROM_PLATFORMS.find(item => game.platformLinks.some(link => link.id === item.id));
  const date = release?.date ?? game.release;
  return <article className={`games-rom-card${landscape ? " is-landscape" : ""}`}><button className="games-rom-card-main" data-game={game.id} onClick={() => open(game)}><div className="games-rom-cover"><GameArt src={landscape ? game.screenshots[0] || game.hero : game.portrait ?? game.capsule} fallback={game.portrait ?? game.capsule}/></div><h3>{game.name}</h3><span>{[date && new Date(date * 1000).getUTCFullYear(), system?.short].filter(Boolean).join(" · ")}</span></button><div className="games-rom-card-meta"><RomScore game={game}/><span>{game.genres[0]?.name}</span><button className="games-icon-button" aria-pressed={selected} aria-label={`${t(selected ? "games.saved" : "games.save")}: ${game.name}`} onClick={() => save(detailEditionTarget(game))}>{selected ? <Check size={15}/> : <Bookmark size={15}/>}</button></div></article>;
}
