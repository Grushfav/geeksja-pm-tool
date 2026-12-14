"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { StageTrack } from "@/components/stage-track";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { FeatureStatus } from "@/lib/features";
import { countdownLabel, type StageState } from "@/lib/overview";
import { cn } from "@/lib/utils";

export function ProjectHero({
  projectId,
  projectName,
  stage,
  marks,
  lead,
  summary,
  countdown,
}: {
  projectId: string;
  projectName: string;
  stage: FeatureStatus | null;
  marks: { status: FeatureStatus; state: StageState }[];
  lead: string;
  summary?: string | null;
  countdown?: { days: number; version: string } | null;
}) {
  return (
    <ProjectTabs
      projectId={projectId}
      projectName={projectName}
      titleAs="h1"
      stage={stage}
      marks={marks}
      lead={lead}
      summary={summary}
      countdown={countdown}
    />
  );
}

export function ProjectTabs({
  projectId,
  projectName,
  titleAs = "p",
  stage,
  marks,
  lead,
  summary,
  countdown,
}: {
  projectId: string;
  projectName?: string;
  titleAs?: "h1" | "p";
  stage?: FeatureStatus | null;
  marks?: { status: FeatureStatus; state: StageState }[];
  lead?: string;
  summary?: string | null;
  countdown?: { days: number; version: string } | null;
}) {
  const pathname = usePathname();
  const { data } = authClient.useSession();
  const staff = canWrite(roleOf(data?.user));
  const name = projectName || "Project";
  const base = `/projects/${projectId}`;
  const tabs = [
    { href: base, label: "Overview", current: pathname === base || pathname === `${base}/edit` },
    { href: `${base}/features`, label: "Features", current: pathname.startsWith(`${base}/features`) },
    { href: `${base}/roadmap`, label: "Roadmap", current: pathname === `${base}/roadmap` },
    ...(staff ? [{ href: `${base}/board`, label: "Board", current: pathname === `${base}/board` }] : []),
    { href: `${base}/tickets`, label: "Tickets", current: pathname.startsWith(`${base}/tickets`) },
    { href: `${base}/releases`, label: "Releases", current: pathname.startsWith(`${base}/releases`) },
  ];
  const Title = titleAs;
  const full = stage !== undefined;

  return (
    <div className="relative rounded-[28px] bg-hero px-5 pt-5 text-white lg:px-8">
      {countdown ? (
        <p className="absolute top-4 right-4 grid h-[4.5rem] w-[4.5rem] rotate-6 place-items-center rounded-2xl bg-mango text-center text-on-fill shadow-lift lg:top-6 lg:right-8 lg:h-24 lg:w-24">
          <span>
            <span className="block font-display text-[22px] leading-none font-extrabold lg:text-[28px]">{countdownLabel(countdown.days)}</span>
            <span className="mt-1 block text-[11px] font-bold leading-tight">to {countdown.version}</span>
          </span>
        </p>
      ) : null}
      <Title
        className={
          full
            ? "font-display max-w-4xl text-[44px] leading-[0.95] font-extrabold break-words lg:text-[72px]"
            : "font-display text-[32px] leading-none font-extrabold lg:text-[44px]"
        }
      >
        {name}
      </Title>
      {full ? (
        <>
          {lead ? <p className="mt-3 max-w-3xl text-[17px] leading-snug text-white lg:text-[19px]">{lead}</p> : null}
          {summary ? <p className="mt-2 max-w-3xl text-[16px] leading-relaxed text-on-hero">{summary}</p> : null}
          <div className={cn("mt-5", countdown && "pr-24 lg:pr-32")}>
            <StageTrack marks={marks ?? []} />
          </div>
        </>
      ) : null}
      <div className={cn("-mx-5 border-t border-white/15 px-5 lg:-mx-8 lg:px-8", full ? "mt-5" : "mt-3")}>
        <nav aria-label="Project" className="flex gap-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.current ? "page" : undefined}
              className={cn(
                "relative flex h-12 items-center whitespace-nowrap font-display text-[17px]",
                tab.current
                  ? "font-bold text-white after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-mango"
                  : "font-medium text-on-hero",
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
