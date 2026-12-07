import { Star } from "lucide-react";
import { ImdbIcon } from "@/components/icons/imdb-icon";

export function EpisodeRatingBadge({ value, isImdb }: { value: number; isImdb: boolean }) {
  const isPeak = value >= 9.7;
  return (
    <span
      className={
        isPeak
          ? "inline-flex items-center gap-1 rounded-md bg-amber-400/20 px-1.5 py-0.5 ring-1 ring-amber-400/50 shadow-[0_0_12px_rgba(251,191,36,0.35)]"
          : "inline-flex items-center gap-1"
      }
      title={isPeak ? "Peak Episode (9.7+)" : undefined}
    >
      {isImdb ? (
        <ImdbIcon className="h-3.5 w-auto rounded-[2px] shadow-sm" />
      ) : (
        <Star className="h-3.5 w-3.5 text-amber-400" fill="currentColor" strokeWidth={0} />
      )}
      <span className={`text-[12px] font-bold ${isPeak ? "text-amber-300" : "text-white"}`}>
        {value.toFixed(1)}
      </span>
    </span>
  );
}
