"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import { featureStatusLabel, featureStatuses, type FeatureStatus, type RoadmapProject } from "@/lib/features";

export default function RoadmapPage() {
  const [projects, setProjects] = useState<RoadmapProject[] | null>(null);
  const [totals, setTotals] = useState<Record<FeatureStatus, number> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ totals: Record<FeatureStatus, number>; projects: RoadmapProject[] }>("/api/roadmap")
      .then((body) => {
        setTotals(body.totals);
        setProjects(body.projects);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/roadmap";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load the roadmap.");
        setProjects([]);
      });
  }, []);

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Roadmap</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        Where every project stands. Open a project for the full board.
      </p>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {totals ? (
        <dl className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {featureStatuses.map((status) => (
            <div key={status} className="rounded-lg border border-border bg-card px-3 py-3">
              <dt className="text-xs text-muted-foreground">{featureStatusLabel[status]}</dt>
              <dd className="mt-1 font-display text-[22px] font-bold leading-tight">{totals[status]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {projects === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading roadmap…</p> : null}
      {projects?.length === 0 && !error ? (
        <p className="mt-10 text-muted-foreground">No projects yet.</p>
      ) : null}
      <ul className="mt-8 grid gap-4">
        {projects?.map((project) => (
          <li key={project.id} className="rounded-lg border border-border bg-card px-4 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-[22px] font-bold leading-tight">
                <Link href={`/projects/${project.id}/roadmap`} className="hover:text-primary">
                  {project.name}
                </Link>
              </h2>
              <Badge tone={project.visibility}>{project.visibility === "shared" ? "Shared" : "Members only"}</Badge>
            </div>
            <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {featureStatuses.map((status) => (
                <span key={status}>
                  {featureStatusLabel[status]} {project.counts[status]}
                </span>
              ))}
            </p>
            {project.highlights.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">Nothing in progress.</p>
            ) : (
              <ul className="mt-4 divide-y divide-border border-t border-border">
                {project.highlights.map((feature) => (
                  <li key={feature.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                    <Link href={`/projects/${project.id}/features/${feature.id}`} className="font-medium hover:text-primary">
                      {feature.title}
                    </Link>
                    <span className="text-muted-foreground">
                      {featureStatusLabel[feature.status]}
                      {feature.release ? ` · ${feature.release.version}` : ""}
                      {feature.assigneeName ? ` · ${feature.assigneeName}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
