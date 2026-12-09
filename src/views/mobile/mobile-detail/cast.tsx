import { Poster } from "@/components/poster";
import type { CastEntry, PersonRef, TmdbDetail } from "@/lib/providers/tmdb";
import { useT } from "@/lib/i18n";
import { HIDE_SCROLL } from "./data";
import { dedupeCast } from "./anime-data";
import { Line, SectionTitle } from "./ui";

type OnPerson = (id: number, name: string) => void;

export function CrewSection({
  detail,
  fallbackCrew,
  onPerson,
}: {
  detail: TmdbDetail | null;
  fallbackCrew?: { directors: PersonRef[]; writers: PersonRef[]; creators: PersonRef[] };
  onPerson?: OnPerson;
}) {
  const t = useT();
  const directors = detail?.directors?.length ? detail.directors : (fallbackCrew?.directors ?? []);
  const creators = detail?.creators?.length ? detail.creators : (fallbackCrew?.creators ?? []);
  const writers = detail?.writers?.length ? detail.writers : (fallbackCrew?.writers ?? []);
  const groups: Array<{ label: string; people: PersonRef[] }> = [];
  if (directors.length > 0)
    groups.push({
      label: directors.length === 1 ? t("Director") : t("Directors"),
      people: directors,
    });
  if (creators.length > 0)
    groups.push({
      label: creators.length === 1 ? t("Creator") : t("Creators"),
      people: creators,
    });
  if (writers.length > 0)
    groups.push({
      label: writers.length === 1 ? t("Writer") : t("Writers"),
      people: writers.slice(0, 4),
    });
  if (groups.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{t("Crew")}</SectionTitle>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        {groups.map((g) => (
          <div key={g.label} className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-subtle">
              {g.label}
            </span>
            <span className="text-[13.5px] leading-snug text-ink">
              {g.people.map((p, i) => (
                <span key={`${p.id}-${p.name}-${i}`}>
                  <PersonName person={p} onPerson={onPerson} />
                  {i < g.people.length - 1 && ", "}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function PersonName({ person, onPerson }: { person: PersonRef; onPerson?: OnPerson }) {
  if (!onPerson) return <span className="text-ink">{person.name}</span>;
  return (
    <button
      type="button"
      onClick={() => onPerson(person.id, person.name)}
      className="rounded text-ink underline decoration-edge-soft underline-offset-[3px] transition-colors active:text-accent active:decoration-accent motion-reduce:transition-none"
    >
      {person.name}
    </button>
  );
}

export function CastRow({ cast, onPerson }: { cast: CastEntry[]; onPerson?: OnPerson }) {
  const t = useT();
  const shown = dedupeCast(cast).slice(0, 20);
  return (
    <section className="flex flex-col gap-3.5">
      <SectionTitle>{t("Cast")}</SectionTitle>
      <div
        className={`-mx-5 flex snap-x snap-proximity gap-3.5 overflow-x-auto px-5 ${HIDE_SCROLL}`}
      >
        {shown.map((c, i) => (
          <CastChip key={`${c.id}-${c.name}-${i}`} cast={c} onPerson={onPerson} />
        ))}
      </div>
    </section>
  );
}

function CastChip({ cast, onPerson }: { cast: CastEntry; onPerson?: OnPerson }) {
  const photo = cast.profilePath
    ? cast.profilePath.startsWith("http")
      ? cast.profilePath
      : `https://image.tmdb.org/t/p/w185${cast.profilePath}`
    : undefined;
  const linkable = !!onPerson;
  const Wrap: "button" | "div" = linkable ? "button" : "div";
  const wrapProps = linkable
    ? { onClick: () => onPerson!(cast.id, cast.name), type: "button" as const }
    : {};
  return (
    <Wrap
      {...wrapProps}
      className={`flex w-[88px] shrink-0 snap-start flex-col gap-2 text-start ${
        linkable ? "transition-transform active:scale-[0.97] motion-reduce:transition-none" : ""
      }`}
    >
      <Poster
        src={photo}
        seed={cast.id > 0 ? String(cast.id) : cast.name}
        ratio="portrait"
        lazy
        className="rounded-xl ring-1 ring-white/10"
      />
      <div className="flex flex-col gap-0.5">
        <p className="line-clamp-1 text-[12.5px] font-medium text-ink">{cast.name}</p>
        {cast.character && (
          <p className="line-clamp-1 text-[11.5px] leading-tight text-ink-subtle">
            {cast.character}
          </p>
        )}
      </div>
    </Wrap>
  );
}

export function CastSkeleton() {
  const t = useT();
  return (
    <section className="flex flex-col gap-3.5">
      <SectionTitle>{t("Cast")}</SectionTitle>
      <div className={`-mx-5 flex gap-3.5 overflow-x-auto px-5 ${HIDE_SCROLL}`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex w-[88px] shrink-0 flex-col gap-2">
            <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-elevated/70" />
            <Line className="w-3/4" />
          </div>
        ))}
      </div>
    </section>
  );
}
