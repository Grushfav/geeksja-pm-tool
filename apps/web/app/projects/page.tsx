"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { formatWhen, statusLabel, visibilityLabel, type Project } from "@/lib/projects";

export default function ProjectsPage() {
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ projects: Project[] }>("/api/projects")
      .then((body) => setProjects(body.projects))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/projects";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load projects.");
        setProjects([]);
      });
  }, []);

  return (
    <div>
      <PageTitle title="Projects" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Projects</h1>
          <p className="mt-2 text-muted-foreground">
            {role === "client" ? "Work that has been shared with you." : "Everything the team is tracking."}
          </p>
        </div>
        {canWrite(role) ? (
          <Button asChild>
            <Link href="/projects/new">New project</Link>
          </Button>
        ) : null}
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {projects === null ? <p className="mt-8 text-sm text-muted-foreground">Loading projects…</p> : null}
      {projects?.length === 0 && !error ? (
        <p className="mt-10 max-w-md text-muted-foreground">
          No projects yet. When a member adds one, it will show up here.
        </p>
      ) : null}
      <ul className="mt-8 divide-y divide-border border-y border-border">
        {projects?.map((project) => (
          <li key={project.id}>
            <Link href={`/projects/${project.id}`} className="grid gap-2 py-4 hover:bg-card sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-2">
              <div>
                <p className="font-medium">{project.name}</p>
                <p className="text-sm text-muted-foreground">{project.summary || "No summary yet."}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone={project.status}>{statusLabel[project.status]}</Badge>
                <Badge tone={project.visibility}>{visibilityLabel[project.visibility]}</Badge>
                <span>Updated {formatWhen(project.updatedAt)}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
