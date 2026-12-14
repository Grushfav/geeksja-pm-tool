import { featureStatusLabel, type FeatureStatus } from "@/lib/features";
import type { StageState } from "@/lib/overview";
import { cn } from "@/lib/utils";

export function StageTrack({
  marks,
}: {
  marks: { status: FeatureStatus; state: StageState }[];
}) {
  return (
    <ol id="project-stages" className="flex flex-wrap gap-2" aria-label="Project stages">
      {marks.map((mark) => (
        <li key={mark.status} aria-current={mark.state === "current" ? "step" : undefined}>
          <span
            className={cn(
              "flex h-10 items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold lg:h-11 lg:px-4",
              mark.state === "current" && "bg-mango text-on-fill",
              mark.state === "done" && "bg-white/15 text-white",
              mark.state === "open" && "bg-white text-on-fill",
              mark.state === "upcoming" && "border-2 border-white/40 text-on-hero",
            )}
          >
            {mark.state === "done" ? (
              <>
                <span className="sr-only">Done, </span>
                <CheckIcon />
              </>
            ) : null}
            {mark.state === "open" ? <span className="sr-only">Still has work, </span> : null}
            {featureStatusLabel[mark.status]}
          </span>
        </li>
      ))}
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
