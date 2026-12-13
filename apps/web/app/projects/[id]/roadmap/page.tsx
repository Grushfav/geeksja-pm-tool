"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FeatureMeta } from "@/components/feature-meta";
import { ProjectNav } from "@/components/project-nav";
import { ApiError, api } from "@/lib/api";
import { featureStatusLabel, type FeatureStatus, type RoadmapColumn } from "@/lib/features";

const columnAccent: Record<FeatureStatus, string> = {
  backlog: "border-t-border",
  planned: "border-t-gold",
  development: "border-t-primary",
  testing: "border-t-gold",
  ready: "border-t-primary",
  released: "border-t-muted-foreground",
};

export default function ProjectRoadmapPage() {
  const params = useParams<{ id: string }>();
  const [name, setName] = useState("Project");
  const [columns, setColumns] = useState<RoadmapColumn[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ project: { name: string }; columns: RoadmapColumn[] }>(`/api/projects/${params.id}/roadmap`)
      .then((body) => {
        setName(body.project.name);
        setColumns(body.columns);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/roadmap`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load the roadmap.");
      });
  }, [params.id]);

  return (
    <div>
      <ProjectNav projectId={params.id} projectName={name} />
      <h1 className="mt-4 font-serif text-4xl tracking-tight">Roadmap</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        {name} grouped by status. Scroll sideways to move from backlog to released.
      </p>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {columns === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading roadmap…</p> : null}
      {columns ? (
        <div className="-mx-5 mt-8 overflow-x-auto px-5 pb-4">
          <div className="flex w-max gap-3">
            {columns.map((column) => (
              <section
                key={column.status}
                className={`w-64 shrink-0 rounded-lg border border-border border-t-4 bg-card ${columnAccent[column.status]}`}
              >
                <header className="flex items-baseline justify-between gap-2 px-3 py-3">
                  <h2 className="font-medium">{featureStatusLabel[column.status]}</h2>
                  <span className="text-xs text-muted-foreground">{column.features.length}</span>
                </header>
                <ul className="grid gap-2 px-3 pb-3">
                  {column.features.length === 0 ? (
                    <li className="pb-2 text-sm text-muted-foreground">Nothing here.</li>
                  ) : null}
                  {column.features.map((feature) => (
                    <li key={feature.id}>
                      <Link
                        href={`/projects/${params.id}/features/${feature.id}`}
                        className="block rounded-md border border-border bg-background px-3 py-3 hover:border-primary/40"
                      >
                        <p className="font-medium leading-snug">{feature.title}</p>
                        <div className="mt-2">
                          <FeatureMeta feature={feature} showStatus={false} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
