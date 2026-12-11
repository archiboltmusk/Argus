import { useMemo } from "react";
import { Sparkles } from "lucide-react";
import { Play } from "@/components/icons/music-icons";
import { Poster } from "@/components/poster";
import type { MusicTrack } from "@/lib/music/types";

export function MusicReplayCard({
  recents,
  likedCount,
  onPlayMix,
}: {
  recents: MusicTrack[];
  likedCount: number;
  onPlayMix: () => void;
}) {
  const stats = useMemo(() => {
    const artistCounts = new Map<string, number>();
    const trackCounts = new Map<string, { track: MusicTrack; count: number }>();
    const artworks: string[] = [];
    const seenArt = new Set<string>();
    let totalSeconds = 0;

    for (const track of recents) {
      totalSeconds += track.durationSeconds > 0 ? track.durationSeconds : 0;
      const artist = track.artist.split(",")[0]?.trim() || track.artist;
      if (artist) {
        artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
      }
      const key = `${track.connectorId}:${track.id}`;
      const prev = trackCounts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        trackCounts.set(key, { track, count: 1 });
      }
      if (track.artwork && !seenArt.has(track.artwork) && artworks.length < 4) {
        seenArt.add(track.artwork);
        artworks.push(track.artwork);
      }
    }

    let topArtist = recents[0]?.artist ?? "";
    let topArtistCount = 0;
    for (const [name, count] of artistCounts) {
      if (count > topArtistCount) {
        topArtist = name;
        topArtistCount = count;
      }
    }

    let topTrack = recents[0] ?? null;
    let topTrackCount = 0;
    for (const entry of trackCounts.values()) {
      if (entry.count > topTrackCount) {
        topTrack = entry.track;
        topTrackCount = entry.count;
      }
    }

    return {
      recentCount: recents.length,
      uniqueArtists: artistCounts.size,
      totalMinutes: Math.max(1, Math.round(totalSeconds / 60)),
      topArtist,
      topTrack,
      artworks,
    };
  }, [recents]);

  if (recents.length === 0) return null;

  return (
    <section className="music-replay-card" aria-label="Your Replay">
      <div className="music-replay-collage" data-count={stats.artworks.length}>
        {stats.artworks.length >= 4 ? (
          stats.artworks.slice(0, 4).map((src, index) => (
            <div key={src} className="music-replay-tile">
              <Poster src={src} seed={`replay:${index}`} ratio="square" />
            </div>
          ))
        ) : (
          <div className="music-replay-tile music-replay-tile-single">
            <Poster
              src={recents[0]?.artwork}
              seed={`replay:${recents[0]?.id ?? "mix"}`}
              ratio="square"
            />
          </div>
        )}
      </div>

      <div className="music-replay-body">
        <div className="music-replay-eyebrow">
          <Sparkles size={13} aria-hidden="true" />
          <span>Your Replay</span>
        </div>
        <h3>
          {stats.topArtist ? `${stats.topArtist} & your heavy rotation` : "Your listening rotation"}
        </h3>
        {stats.topTrack && (
          <p className="music-replay-sub">
            Most played recently: <strong>{stats.topTrack.title}</strong>
          </p>
        )}

        <div className="music-replay-stats">
          <div>
            <strong>{stats.recentCount}</strong>
            <span>Recent plays</span>
          </div>
          <div>
            <strong>{likedCount}</strong>
            <span>Saved tracks</span>
          </div>
          <div>
            <strong>{stats.uniqueArtists}</strong>
            <span>Artists</span>
          </div>
          <div>
            <strong>{stats.totalMinutes}m</strong>
            <span>Queue time</span>
          </div>
        </div>
      </div>

      <button type="button" className="music-replay-play" onClick={onPlayMix}>
        <Play size={15} fill="currentColor" aria-hidden="true" />
        <span>Play Replay Mix</span>
      </button>
    </section>
  );
}
