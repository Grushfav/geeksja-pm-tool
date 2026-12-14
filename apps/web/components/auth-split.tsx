import Link from "next/link";
import type { ReactNode } from "react";

const stages = ["Backlog", "Planned", "Development", "Testing", "Ready", "Released"] as const;

export function AuthSplit({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,560px)_1fr]">
      <div className="flex flex-col bg-card px-6 py-8 lg:px-16">
        <Link href="/" className="font-display flex items-center gap-1.5 text-[24px] font-extrabold">
          <span className="grid size-8 place-items-center rounded-lg bg-mango text-[17px] text-on-fill" aria-hidden="true">
            g
          </span>
          geeksja
          <span className="sr-only"> home</span>
        </Link>
        <div className="my-auto w-full max-w-[400px] py-10">{children}</div>
        <p className="text-[13px] text-ink-3">
          Protected by GeeksJA.{" "}
          <a className="underline underline-offset-4" href="mailto:gavin@geeksja.com">
            Contact
          </a>
        </p>
        {footer}
      </div>
      <aside className="relative hidden flex-col justify-end overflow-hidden bg-hero p-16 text-white lg:flex" aria-label="About GeeksJA Hub">
        <svg className="absolute -top-32 -right-32 size-[640px] text-hero-deep" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" strokeWidth="22" />
          <circle cx="100" cy="100" r="46" fill="none" stroke="currentColor" strokeWidth="22" />
        </svg>
        <div className="tilt absolute top-20 right-20 grid size-[168px] -rotate-6 place-items-center rounded-full bg-mango text-center text-on-fill">
          <div>
            <div className="font-display text-[64px] leading-none font-extrabold">27</div>
            <div className="text-[14px] font-bold">days to v2.4</div>
          </div>
        </div>
        <p className="font-display relative max-w-[14ch] text-[56px] leading-[0.98] font-extrabold">
          Every stage. Every update. Every release.
        </p>
        <ol className="relative mt-8 flex flex-wrap gap-2" aria-label="Release stages">
          {stages.map((stage) => (
            <li key={stage}>
              <span
                className={
                  stage === "Testing"
                    ? "flex h-11 items-center rounded-full bg-mango px-4 text-[15px] font-semibold text-on-fill"
                    : stage === "Ready" || stage === "Released"
                      ? "flex h-11 items-center rounded-full border-2 border-white/40 px-4 text-[15px] font-semibold text-on-hero"
                      : "flex h-11 items-center rounded-full bg-white/15 px-4 text-[15px] font-semibold"
                }
                aria-current={stage === "Testing" ? "step" : undefined}
              >
                {stage}
              </span>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
