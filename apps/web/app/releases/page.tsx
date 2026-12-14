"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import { formatDay } from "@/lib/features";
import { releaseStatusLabel, type Release } from "@/lib/releases";

export default function ReleasesOverviewPage() {
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ releases: Release[] }>("/api/releases")
      .then((body) => setReleases(body.releases))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/releases";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load releases.");
        setReleases([]);
      });
  }, []);

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Releases</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        Every project, newest first. Drafts stay with the team until they are published.
      </p>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {releases === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading releases…</p> : null}
      {releases?.length === 0 && !error ? <p className="mt-10 text-muted-foreground">No releases yet.</p> : null}
      <ul className="mt-8 divide-y divide-border border-y border-border">
        {releases?.map((release) => (
          <li key={release.id} className="flex flex-wrap items-baseline justify-between gap-3 py-4">
            <div className="min-w-0">
              <Link href={`/projects/${release.projectId}/releases/${release.id}`} className="font-medium hover:text-primary">
                {release.version}
                {release.name ? ` · ${release.name}` : ""}
              </Link>
              <p className="text-sm text-muted-foreground">
                <Link href={`/projects/${release.projectId}/releases`} className="hover:text-foreground">
                  {release.projectName}
                </Link>
                {release.visibility === "internal" ? " · Members only" : ""}
              </p>
            </div>
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span>{releaseWhen(release)}</span>
              <Badge tone={release.status}>{releaseStatusLabel[release.status]}</Badge>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function releaseWhen(release: Release) {
  if (release.releaseDate) return formatDay(release.releaseDate);
  if (release.releasedAt) return formatDay(release.releasedAt.slice(0, 10));
  return "No date";
}
