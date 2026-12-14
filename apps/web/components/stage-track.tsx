import { featureStatuses, featureStatusLabel, type FeatureStatus } from "@/lib/features";
import { cn } from "@/lib/utils";

export function StageTrack({ current }: { current: FeatureStatus | null }) {
  const index = current === null ? -1 : featureStatuses.indexOf(current);
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Project stages">
      {featureStatuses.map((status, step) => {
        const state = index < 0 ? "upcoming" : step < index ? "done" : step === index ? "current" : "upcoming";
        return (
          <li key={status} aria-current={state === "current" ? "step" : undefined}>
            <span
              className={cn(
                "flex h-10 items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold lg:h-11 lg:px-4",
                state === "current" && "bg-mango text-on-fill",
                state === "done" && "bg-white/15 text-white",
                state === "upcoming" && "border-2 border-white/40 text-on-hero",
              )}
            >
              {state === "done" ? (
                <>
                  <span className="sr-only">Done, </span>
                  <CheckIcon />
                </>
              ) : null}
              {featureStatusLabel[status]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CheckIcon() {
  return (
    <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
