import type { Metadata } from "next";
import { HomeActions } from "@/components/home-actions";
import { HomeScreen } from "@/components/home-screen";
import Link from "next/link";

export const metadata: Metadata = { title: { absolute: "Home, GeeksJA Hub" } };

export default function HomePage() {
  return (
    <HomeScreen>
    <section className="overflow-hidden rounded-[28px] bg-hero px-6 py-12 text-white sm:px-10 lg:px-16 lg:py-20">
      <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="max-w-2xl">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-on-hero">GeeksJA Project Hub</p>
          <h1 className="mt-5 font-display text-[42px] leading-[0.96] font-extrabold tracking-tight text-balance sm:text-6xl lg:text-[76px]">Good work, in the open.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/85">A clear view of what we’re building, what needs your attention, and what ships next.</p>
          <div className="mt-8 flex flex-wrap gap-3"><HomeActions /></div>
          <p className="mt-4 text-sm text-white/75">Project access is by invitation.</p>
        </div>
        <div className="rounded-[24px] bg-card p-5 text-foreground shadow-pop sm:p-7">
          <div className="flex items-center justify-between"><span className="text-sm font-semibold text-muted-foreground">PROJECT PULSE</span><span className="rounded-full bg-mint px-3 py-1 text-sm font-bold text-on-fill">On track</span></div>
          <h2 className="mt-5 font-display text-3xl font-extrabold">Courier App v2</h2>
          <p className="mt-2 text-muted-foreground">Driver payouts · Testing</p>
          <div className="mt-7 grid grid-cols-4 gap-2" aria-label="Project progress"><span className="h-2 rounded-full bg-mint"/><span className="h-2 rounded-full bg-mint"/><span className="h-2 rounded-full bg-mango"/><span className="h-2 rounded-full bg-muted"/></div>
          <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-sm"><span>Next release</span><strong>v2.4 · Jan 9</strong></div>
          <div className="mt-4 rounded-2xl bg-accent/30 p-4"><p className="text-sm font-bold">One thing needs you</p><p className="mt-1 text-sm text-muted-foreground">Review the updated payout summary.</p></div>
        </div>
      </div>
    </section>
    <section className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Hub features">
      {[['Roadmap','See what is planned, in progress, and ready.'],['Project board','Follow work as it moves through the team.'],['Support tickets','Ask a question or report an issue with context.'],['Release notes','Know what changed when a version ships.']].map(([title,body])=><article key={title} className="rounded-[20px] bg-card p-5"><h2 className="font-display text-xl font-bold">{title}</h2><p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p></article>)}
    </section>
    <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-sm text-muted-foreground"><span>Built by GeeksJA. Shared with your project team.</span><Link className="font-semibold text-link underline underline-offset-4" href="mailto:hello@geeksja.com">Talk to GeeksJA</Link></footer>
    </HomeScreen>
  );
}
