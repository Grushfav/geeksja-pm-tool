"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ProjectTabs } from "@/components/project-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { formatDay } from "@/lib/features";
import { notesPreview, releaseStatusLabel, type Release } from "@/lib/releases";

export default function ProjectReleasesPage() {
  const params = useParams<{ id: string }>();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [name, setName] = useState("Project");
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ project: { name: string }; releases: Release[] }>(`/api/projects/${params.id}/releases`)
      .then((body) => {
        setName(body.project.name);
        setReleases(body.releases);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/releases`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load releases.");
        setReleases([]);
      });
  }, [params.id]);

  const published = releases?.filter((release) => release.status === "released") ?? [];
  const working = releases?.filter((release) => release.status !== "released") ?? [];

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={name} />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Releases</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">Published notes for {name}, newest first.</p>
        </div>
        {canWrite(role) ? (
          <Button asChild>
            <Link href={`/projects/${params.id}/releases/new`}>New release</Link>
          </Button>
        ) : null}
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {releases === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading releases…</p> : null}

      {canWrite(role) && working.length > 0 ? (
        <section className="mt-10">
          <h2 className="font-display text-[22px] font-bold leading-tight">In progress</h2>
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {working.map((release) => (
              <li key={release.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
                <Link href={`/projects/${params.id}/releases/${release.id}/edit`} className="font-medium hover:text-primary">
                  {release.version}
                  {release.name ? ` · ${release.name}` : ""}
                </Link>
                <Badge tone={release.status}>{releaseStatusLabel[release.status]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {published.length === 0 && releases !== null && !error ? (
        <p className="mt-10 text-muted-foreground">No published releases yet.</p>
      ) : null}
      <ul className="mt-8 grid gap-4">
        {published.map((release) => (
          <li key={release.id} className="rounded-lg border border-border bg-card px-4 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-[22px] font-bold leading-tight">
                <Link href={`/projects/${params.id}/releases/${release.id}`} className="hover:text-primary">
                  {release.version}
                  {release.name ? ` ${release.name}` : ""}
                </Link>
              </h2>
              <span className="text-sm text-muted-foreground">{releaseWhen(release)}</span>
            </div>
            {release.notes ? <p className="mt-3 text-sm text-muted-foreground">{notesPreview(release.notes)}</p> : null}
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
