"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FeatureMeta } from "@/components/feature-meta";
import { ProjectTabs } from "@/components/project-tabs";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { featureStatusLabel, featureStatuses, type Feature, type FeatureStatus } from "@/lib/features";
import type { Project } from "@/lib/projects";

export default function FeaturesPage() {
  const params = useParams<{ id: string }>();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projectName, setProjectName] = useState("Project");
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<FeatureStatus | "all">("all");

  useEffect(() => {
    Promise.all([
      api<{ project: Project }>(`/api/projects/${params.id}`),
      api<{ features: Feature[] }>(`/api/projects/${params.id}/features`),
    ])
      .then(([projectBody, featureBody]) => {
        setProjectName(projectBody.project.name);
        setFeatures(featureBody.features);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/features`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load features.");
        setFeatures([]);
      });
  }, [params.id]);

  const visible = features?.filter((feature) => status === "all" || feature.status === status) ?? [];

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={projectName} />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Features</h1>
          <p className="mt-2 text-muted-foreground">What {projectName} is building, and where each piece sits.</p>
        </div>
        {canWrite(role) ? (
          <Button asChild>
            <Link href={`/projects/${params.id}/features/new`}>New feature</Link>
          </Button>
        ) : null}
      </div>
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        <FilterChip active={status === "all"} onClick={() => setStatus("all")}>
          All
        </FilterChip>
        {featureStatuses.map((item) => (
          <FilterChip key={item} active={status === item} onClick={() => setStatus(item)}>
            {featureStatusLabel[item]}
          </FilterChip>
        ))}
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {features === null ? <p className="mt-8 text-sm text-muted-foreground">Loading features…</p> : null}
      {features && visible.length === 0 && !error ? (
        <p className="mt-10 max-w-md text-muted-foreground">
          {features.length === 0 ? "No features yet." : "Nothing in this status."}
        </p>
      ) : null}
      <ul className="mt-6 divide-y divide-border border-y border-border">
        {visible.map((feature) => (
          <li key={feature.id}>
            <Link
              href={`/projects/${params.id}/features/${feature.id}`}
              className="grid gap-2 py-4 hover:bg-card sm:px-2"
            >
              <p className="font-medium">{feature.title}</p>
              {feature.description ? (
                <p className="line-clamp-2 text-sm text-muted-foreground">{feature.description}</p>
              ) : null}
              <FeatureMeta feature={feature} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full px-3 py-1 text-sm ${
        active ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"
      }`}
    >
      {children}
    </button>
  );
}
