import { useEffect, useMemo, useState } from "react";
import { meta as fetchMeta, narrowMediaType, type Meta } from "@/lib/cinemeta";
import { tmdbDetails } from "@/lib/providers/tmdb";

/** A title as far as it is known. One that was opened from a link starts with only its id. */
export function withName(title: Meta, ...names: (string | null | undefined)[]): Meta {
  if (title.name) return title;
  const name = names.find(Boolean);
  return name ? { ...title, name } : title;
}

/** Looks the name up when the page before could not wait for it. */
export function useNamedTitle(title: Meta, tmdbKey: string): Meta {
  const [found, setFound] = useState<{ id: string; name: string; year?: string } | null>(null);
  const { id, type } = title;
  const wanted = !title.name;
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    void (async () => {
      // In the order of the title page, which has the name in the reader's language from TMDB.
      const detail = tmdbKey
        ? await tmdbDetails(tmdbKey, { id, type, name: "" }).catch(() => null)
        : null;
      let name = detail?.title;
      let year = detail?.year;
      if (!name) {
        const full = await fetchMeta(narrowMediaType(type), id).catch(() => null);
        name = full?.name;
        year = full?.releaseInfo;
      }
      if (name && !cancelled) setFound({ id, name, year });
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, id, type, tmdbKey]);
  return useMemo(() => {
    if (title.name || found?.id !== title.id) return title;
    return { ...withName(title, found.name), releaseInfo: title.releaseInfo ?? found.year };
  }, [title, found]);
}
