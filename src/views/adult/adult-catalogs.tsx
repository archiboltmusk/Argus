import { useEffect, useMemo, useState } from "react";
import { Check, Pin, Puzzle, SlidersHorizontal, X } from "lucide-react";
import { PencilOutlineIcon } from "@/components/icons/pencil-outline";
import { Search } from "@/components/icons/search-icon";
import { useAuth } from "@/lib/auth";
import {
  catalogTypeLabelKey,
  listAdultBrowseCatalogs,
  type BrowseCatalog,
} from "@/lib/catalog-browse";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { AddonFilterSelect } from "@/views/catalogs/addon-filter-select";
import { CatalogManageList } from "@/views/catalogs/catalog-manage-list";
import { CatalogShelf } from "@/views/catalogs/catalog-shelf";
import { useCatalogList } from "@/views/catalogs/use-catalog-list";

export function AdultCatalogsTab({
  onOpenAddons,
  externalQuery = "",
}: {
  onOpenAddons: () => void;
  externalQuery?: string;
}) {
  const t = useT();
  const { authKey } = useAuth();
  const { settings, update } = useSettings();
  const [catalogs, setCatalogs] = useState<BrowseCatalog[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [addonFilter, setAddonFilter] = useState("all");
  const [customize, setCustomize] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void listAdultBrowseCatalogs(authKey).then((list) => {
      if (cancelled) return;
      setCatalogs(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [authKey]);

  const effectiveQuery = query.trim() ? query : externalQuery;
  const pinned = settings.adultCatalogsPinned ?? [];
  const hidden = settings.adultCatalogsHidden ?? [];
  const { types, addons, filtered, pinnedCats, pinnedSet, hiddenSet, groups } = useCatalogList(
    catalogs,
    { query: effectiveQuery, typeFilter, addonFilter },
    pinned,
    hidden,
  );

  const togglePin = (key: string) =>
    update({
      adultCatalogsPinned: pinned.includes(key)
        ? pinned.filter((k) => k !== key)
        : [...pinned, key],
    });
  const toggleHide = (key: string) =>
    update({
      adultCatalogsHidden: hidden.includes(key)
        ? hidden.filter((k) => k !== key)
        : [...hidden, key],
    });
  const movePin = (key: string, dir: -1 | 1) => {
    const arr = [...pinned];
    const i = arr.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    update({ adultCatalogsPinned: arr });
  };

  const hiddenCount = useMemo(
    () => (customize ? 0 : catalogs.filter((c) => hiddenSet.has(c.key)).length),
    [customize, catalogs, hiddenSet],
  );

  return (
    <div className="flex flex-col gap-7">
      {!loading && catalogs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative h-10 w-full max-w-[300px] min-w-[200px]">
              <Search
                size={15}
                className="absolute start-3.5 top-1/2 -translate-y-1/2 text-ink-subtle"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search catalogs")}
                spellCheck={false}
                className="h-full w-full rounded-full border border-edge-soft bg-elevated/40 ps-10 pe-9 text-[13.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-edge"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={t("Clear")}
                  className="absolute end-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-canvas/60 hover:text-ink"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                className={`h-9 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                  typeFilter === "all"
                    ? "bg-ink text-canvas"
                    : "bg-elevated/40 text-ink-muted hover:bg-elevated hover:text-ink"
                }`}
              >
                {t("All")}
              </button>
              {types.map((ty) => {
                const labelKey = catalogTypeLabelKey(ty);
                return (
                  <button
                    key={ty}
                    type="button"
                    onClick={() => setTypeFilter(ty)}
                    className={`h-9 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                      typeFilter === ty
                        ? "bg-ink text-canvas"
                        : "bg-elevated/40 text-ink-muted hover:bg-elevated hover:text-ink"
                    }`}
                  >
                    {labelKey ? t(labelKey) : ty}
                  </button>
                );
              })}
            </div>
            {addons.length > 1 && (
              <AddonFilterSelect addons={addons} value={addonFilter} onChange={setAddonFilter} />
            )}
          </div>

          <button
            type="button"
            onClick={() => setCustomize((v) => !v)}
            className={`flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors ${
              customize
                ? "bg-ink text-canvas"
                : "border border-edge-soft bg-elevated/40 text-ink-muted hover:bg-elevated hover:text-ink"
            }`}
          >
            {customize ? <Check size={15} /> : <PencilOutlineIcon size={13} />}
            {customize ? t("Done") : t("Customize")}
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col gap-10">
          {[0, 1, 2].map((s) => (
            <div key={s} className="flex flex-col gap-3">
              <div className="h-4 w-32 animate-pulse rounded-full bg-elevated/50" />
              <div className="flex gap-3 overflow-hidden">
                {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] w-36 shrink-0 animate-pulse rounded-xl bg-elevated/35"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : catalogs.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-edge-soft bg-canvas/30 px-8 py-16 text-center">
          <Puzzle size={30} strokeWidth={1.6} className="text-ink-subtle" />
          <div className="flex flex-col gap-1">
            <h2 className="text-[17px] font-semibold text-ink">{t("No adult catalogs yet")}</h2>
            <p className="max-w-md text-[13px] leading-relaxed text-ink-muted">
              {t("Install an NSFW add-on in the Add-ons tab and its catalogs show up here as lazy-loaded poster rails.")}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddons}
            className="flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[13.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
          >
            {t("Browse Adult Add-ons")}
          </button>
        </div>
      ) : customize ? (
        filtered.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-edge-soft bg-canvas/30 px-6 py-12 text-center text-[13.5px] text-ink-muted">
            {t("No catalogs match your search.")}
          </p>
        ) : (
          <CatalogManageList
            filtered={filtered}
            pinnedCats={pinnedCats}
            pinnedSet={pinnedSet}
            hiddenSet={hiddenSet}
            onTogglePin={togglePin}
            onToggleHide={toggleHide}
            onMovePin={movePin}
          />
        )
      ) : pinnedCats.length === 0 && groups.length === 0 ? (
        hiddenCount > 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-edge-soft bg-canvas/30 px-8 py-14 text-center">
            <p className="text-[13.5px] text-ink-muted">
              {hiddenCount === 1
                ? t("You've hidden the one catalog that matched.")
                : t("You've hidden every catalog that matched.")}
            </p>
            <button
              type="button"
              onClick={() => setCustomize(true)}
              className="flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated/40 px-5 text-[13.5px] font-semibold text-ink transition-colors hover:bg-elevated"
            >
              <SlidersHorizontal size={15} />
              {t("Customize")}
            </button>
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-edge-soft bg-canvas/30 px-6 py-12 text-center text-[13.5px] text-ink-muted">
            {t("No catalogs match your search.")}
          </p>
        )
      ) : (
        <>
          {pinnedCats.length > 0 && (
            <section className="flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <Pin size={16} className="text-accent" />
                <h2 className="text-[15.5px] font-semibold tracking-tight text-ink">
                  {t("Pinned")}
                </h2>
                <span className="text-[12px] text-ink-subtle">{pinnedCats.length}</span>
              </div>
              <div className="flex flex-col gap-7">
                {pinnedCats.map((c) => (
                  <CatalogShelf key={c.key} catalog={c} />
                ))}
              </div>
            </section>
          )}
          {groups.map((g) => (
            <section key={g.name} className="flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                {g.logo ? (
                  <img
                    src={g.logo}
                    alt=""
                    draggable={false}
                    className="h-6 w-6 rounded-sm object-contain"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-elevated text-[11px] font-bold text-ink-subtle ring-1 ring-edge-soft">
                    {g.name.charAt(0).toUpperCase()}
                  </span>
                )}
                <h2 className="text-[15.5px] font-semibold tracking-tight text-ink">{g.name}</h2>
                <span className="text-[12px] text-ink-subtle">{g.cats.length}</span>
              </div>
              <div className="flex flex-col gap-7">
                {g.cats.map((c) => (
                  <CatalogShelf key={c.key} catalog={c} />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
