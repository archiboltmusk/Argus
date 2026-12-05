import { useEffect } from "react";
import { loadSpriteCues } from "@/lib/adult/stash-sprites";
import { isBundledEngineUrl } from "@/lib/stremio-server";
import { setTrickplayState, trickplaySetUrl, trickplaySpawnEager, trickplayStop } from "@/lib/trickplay";

export function useTrickplay({
  url,
  enabled,
  isLive,
  vttUrl,
  spriteUrl,
  headers,
}: {
  url: string;
  enabled: boolean;
  isLive?: boolean;
  vttUrl?: string;
  spriteUrl?: string;
  headers?: Record<string, string>;
}) {
  useEffect(() => {
    if (!enabled || !url) {
      setTrickplayState({ active: false, bufferedOnly: false });
      return;
    }

    let alive = true;
    const isTorrent = isBundledEngineUrl(url);

    if (vttUrl) {
      void loadSpriteCues(vttUrl, spriteUrl, headers).then((cues) => {
        if (!alive) return;
        if (cues.length > 0) {
          setTrickplayState({ active: true, bufferedOnly: false, spriteCues: cues });
          return;
        }
        setTrickplayState({ active: true, bufferedOnly: isTorrent });
        void trickplaySetUrl(url).then(() => {
          if (alive && !isLive) void trickplaySpawnEager();
        });
      });
      return () => {
        alive = false;
        setTrickplayState({ active: false, bufferedOnly: false });
        void trickplayStop();
      };
    }

    setTrickplayState({ active: true, bufferedOnly: isTorrent });
    void trickplaySetUrl(url).then(() => {
      if (!alive) return;
      if (!isLive) void trickplaySpawnEager();
    });
    return () => {
      alive = false;
      setTrickplayState({ active: false, bufferedOnly: false });
      void trickplayStop();
    };
  }, [url, enabled, isLive, vttUrl, spriteUrl, headers]);
}
