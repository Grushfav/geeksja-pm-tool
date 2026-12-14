"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { ProjectTabs } from "@/components/project-tabs";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import { featureStatusLabel, formatDay, type Feature, type RoadmapColumn } from "@/lib/features";
import { barDate, buildTimeline, localDay, monthLabel, releaseHorizon, timelinePercent, type HorizonName } from "@/lib/overview";
import { releaseStatusLabel, type Release } from "@/lib/releases";

export default function ProjectRoadmapPage() {
  const params = useParams<{ id: string }>();
  const [name, setName] = useState("Project");
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ project: { name: string }; columns: RoadmapColumn[] }>(`/api/projects/${params.id}/roadmap`),
      api<{ releases: Release[] }>(`/api/projects/${params.id}/releases`),
    ])
      .then(([roadmap, releaseBody]) => {
        setName(roadmap.project.name);
        setFeatures(roadmap.columns.flatMap((column) => column.features));
        setReleases(releaseBody.releases);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/roadmap`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load the roadmap.");
      });
  }, [params.id]);

  const timeline = releases ? buildTimeline(releases, features) : null;
  const dated = (timeline?.groups ?? [])
    .map((group) => ({ group, day: barDate(group.release) }))
    .filter((item): item is { group: NonNullable<typeof timeline>["groups"][number]; day: string } => item.day !== null);
  const start = dated[0]?.day ?? null;
  const end = dated[dated.length - 1]?.day ?? null;
  const today = localDay();
  const showToday = start !== null && end !== null && today >= start && today <= end;
  const withYear = start !== null && end !== null && start.slice(0, 4) !== end.slice(0, 4);
  let lastLeft = -100;
  const marks =
    start && end
      ? dated.map((item) => {
          // shortcut: close dates share a nudged spot, the list under the bar keeps the real date
          let left = timelinePercent(item.day, start, end);
          if (left - lastLeft < 12) left = Math.min(92, lastLeft + 12);
          lastLeft = left;
          return { ...item, left };
        })
      : [];

  return (
    <div>
      <PageTitle title={`Roadmap, ${name}`} />
      <ProjectTabs projectId={params.id} projectName={name} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Roadmap</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">Releases in date order. Open a feature to read it.</p>
      {error ? <p className="mt-6 text-sm text-destructive" role="alert">{error}</p> : null}
      {releases === null && !error ? <p className="mt-8 text-sm text-muted-foreground" role="status">Loading roadmap…</p> : null}
      {timeline ? <HorizonBoard projectId={params.id} groups={timeline.groups} today={today} /> : null}
      {timeline && marks.length > 0 && start && end ? (
        <section aria-label="Release timeline" className="mt-6 overflow-x-auto rounded-[24px] bg-card p-5 lg:p-6">
          <div className="min-w-[36rem]">
            <div className="grid grid-cols-4 text-[14px] font-bold text-ink-3">
              {[0, 1, 2, 3].map((index) => {
                const day = index === 0 ? start : index === 3 ? end : mixDay(start, end, index / 3);
                return (
                  <div key={index} className="border-l-2 border-border pl-2">
                    {monthLabel(day, withYear)}
                  </div>
                );
              })}
            </div>
            <div className="relative mt-2 h-32">
              <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border" />
              {showToday ? (
                <div className="absolute top-0 bottom-0 w-0.5 bg-destructive" style={{ left: `${timelinePercent(today, start, end)}%` }}>
                  <span className="absolute top-0 left-2 text-[12px] font-bold text-destructive">Today</span>
                </div>
              ) : null}
              {marks.map(({ group, day, left }) => (
                <div key={group.release.id} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${left}%` }}>
                  <Link
                    href={`/projects/${params.id}/releases/${group.release.id}`}
                    className={pillClass(group.release.status)}
                  >
                    {group.release.version}
                  </Link>
                  <span className="mt-1 block text-center text-[13px] font-semibold text-ink-3">{formatDay(day)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}
      {timeline ? (
        <ol className="mt-4 grid gap-4">
          {timeline.groups.map(({ release, features: items }) => (
            <li key={release.id} className="rounded-[24px] bg-card p-5 lg:p-6">
              <p className="text-[14px] font-bold text-primary">{releaseStatusLabel[release.status]}</p>
              <h2 className="font-display mt-1 text-[26px] leading-tight font-bold">
                <Link href={`/projects/${params.id}/releases/${release.id}`} className="hover:underline">
                  {release.version}
                  {release.name ? ` ${release.name}` : ""}
                </Link>
              </h2>
              {barDate(release) ? (
                <p className="text-[15px] text-muted-foreground">{formatDay(barDate(release) ?? "")}</p>
              ) : (
                <p className="text-[15px] text-muted-foreground">No date</p>
              )}
              {items.length === 0 ? <p className="mt-4 text-[15px] text-muted-foreground">No features on this release yet.</p> : null}
              <ul className="mt-4 grid gap-2">
                {items.map((feature) => (
                  <FeatureRow key={feature.id} projectId={params.id} feature={feature} />
                ))}
              </ul>
            </li>
          ))}
          {timeline.loose.length > 0 ? (
            <li className="rounded-[24px] bg-card p-5 lg:p-6">
              <h2 className="font-display text-[26px] leading-tight font-bold">Not on a release</h2>
              <ul className="mt-4 grid gap-2">
                {timeline.loose.map((feature) => (
                  <FeatureRow key={feature.id} projectId={params.id} feature={feature} />
                ))}
              </ul>
            </li>
          ) : null}
          {timeline.groups.length === 0 && timeline.loose.length === 0 ? (
            <li className="text-[15px] text-muted-foreground">Nothing on the roadmap yet.</li>
          ) : null}
        </ol>
      ) : null}
    </div>
  );
}

const horizonCopy: Record<HorizonName, { title: string; hint: string }> = {
  now: { title: "Now", hint: "Due within three weeks, or already due." },
  next: { title: "Next", hint: "Dated within the next three months." },
  later: { title: "Later", hint: "Further out, or not dated yet." },
};

function HorizonBoard({
  projectId,
  groups,
  today,
}: {
  projectId: string;
  groups: { release: Release; features: Feature[] }[];
  today: string;
}) {
  const lanes: Record<HorizonName, { release: Release; features: Feature[] }[]> = { now: [], next: [], later: [] };
  for (const group of groups) {
    const bucket = releaseHorizon(group.release, today);
    if (bucket === "shipped") continue;
    lanes[bucket].push(group);
  }
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-3">
      {(Object.keys(horizonCopy) as HorizonName[]).map((name) => (
        <section key={name} aria-labelledby={`horizon-${name}`} className="rounded-[24px] bg-card p-5">
          <h2 id={`horizon-${name}`} className="font-display text-[26px] font-bold">
            {horizonCopy[name].title}
          </h2>
          <p className="text-[14px] text-muted-foreground">{horizonCopy[name].hint}</p>
          {lanes[name].length === 0 ? <p className="mt-4 text-[15px] text-muted-foreground">Nothing here.</p> : null}
          <ul className="mt-4 grid gap-3">
            {lanes[name].map(({ release, features: items }) => (
              <li key={release.id} className="rounded-2xl bg-muted p-3">
                <Link href={`/projects/${projectId}/releases/${release.id}`} className="font-display text-[18px] font-bold hover:underline">
                  {release.version}
                  {release.name ? ` ${release.name}` : ""}
                </Link>
                <p className="text-[13px] text-ink-3">{release.releaseDate ? formatDay(release.releaseDate) : "No date"}</p>
                <p className="text-[13px] text-muted-foreground">{items.length === 1 ? "1 feature" : `${items.length} features`}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function FeatureRow({ projectId, feature }: { projectId: string; feature: Feature }) {
  return (
    <li>
      <Link
        href={`/projects/${projectId}/features/${feature.id}`}
        className="flex min-h-11 items-center gap-3 rounded-2xl bg-muted px-4 py-3"
      >
        <span className="min-w-0 flex-1 text-[15px] font-medium">{feature.title}</span>
        <Badge tone={feature.status}>{featureStatusLabel[feature.status]}</Badge>
      </Link>
    </li>
  );
}

function pillClass(status: Release["status"]) {
  const shared = "font-display grid h-10 place-items-center rounded-full px-4 text-[16px] font-bold whitespace-nowrap";
  if (status === "scheduled") return `${shared} bg-mango text-on-fill`;
  if (status === "draft") return `${shared} bg-lilac text-on-fill`;
  return `${shared} bg-foreground text-background`;
}

function mixDay(start: string, end: string, fraction: number) {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  const a = Date.UTC(sy, (sm ?? 1) - 1, sd ?? 1);
  const b = Date.UTC(ey, (em ?? 1) - 1, ed ?? 1);
  const at = new Date(a + (b - a) * fraction);
  const month = String(at.getUTCMonth() + 1).padStart(2, "0");
  const day = String(at.getUTCDate()).padStart(2, "0");
  return `${at.getUTCFullYear()}-${month}-${day}`;
}
