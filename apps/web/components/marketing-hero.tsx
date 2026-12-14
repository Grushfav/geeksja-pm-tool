import Link from "next/link";
import { Button } from "@/components/ui/button";

const stages = ["Backlog", "Planned", "Development", "Testing", "Ready", "Released"] as const;

const points = [
  ["Clients see the stage", "A countdown, a status, and what is waiting on them."],
  ["The team moves the work", "A board by release, tickets, and notes the client never sees."],
  ["Releases go out once", "Publish tells people what shipped, and you can still undo."],
] as const;

export function MarketingHero() {
  return (
    <div>
      <section className="rounded-[28px] bg-hero px-5 py-8 text-white lg:px-10 lg:py-14">
        <p className="text-[13px] font-bold tracking-[0.14em] text-on-hero uppercase">For members and clients</p>
        <h1 className="font-display mt-3 max-w-[12ch] text-[44px] leading-[0.95] font-extrabold lg:text-[80px]">
          See what GeeksJA is building.
        </h1>
        <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-on-hero lg:text-[19px]">
          Projects, a board, tickets, and the notes for each release. Accounts are invite-only.
        </p>
        <div className="mt-8">
          <Button asChild variant="cta" size="48">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
        <ol className="mt-8 flex flex-wrap gap-2" aria-label="Feature stages">
          {stages.map((stage) => (
            <li key={stage}>
              <span className="flex h-11 items-center rounded-full bg-white/15 px-4 text-[15px] font-semibold">{stage}</span>
            </li>
          ))}
        </ol>
      </section>
      <ul className="mt-4 grid gap-4 lg:grid-cols-3">
        {points.map(([title, body]) => (
          <li key={title} className="rounded-[24px] bg-card p-5 lg:p-6">
            <h2 className="font-display text-[22px] font-bold">{title}</h2>
            <p className="mt-2 text-[16px] leading-relaxed text-muted-foreground">{body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
