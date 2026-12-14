"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { StageTrack } from "@/components/stage-track";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { FeatureStatus } from "@/lib/features";
import { cn } from "@/lib/utils";

export function ProjectHero({
  projectId,
  projectName,
  stage,
  lead,
  summary,
}: {
  projectId: string;
  projectName: string;
  stage: FeatureStatus | null;
  lead: string;
  summary?: string | null;
}) {
  return (
    <ProjectTabs projectId={projectId} projectName={projectName} titleAs="h1" stage={stage} lead={lead} summary={summary} />
  );
}

export function ProjectTabs({
  projectId,
  projectName,
  titleAs = "p",
  stage,
  lead,
  summary,
}: {
  projectId: string;
  projectName?: string;
  titleAs?: "h1" | "p";
  stage?: FeatureStatus | null;
  lead?: string;
  summary?: string | null;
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
    <div className="rounded-[28px] bg-hero px-5 pt-5 text-white lg:px-8">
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
          <div className="mt-5">
            <StageTrack current={stage ?? null} />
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
