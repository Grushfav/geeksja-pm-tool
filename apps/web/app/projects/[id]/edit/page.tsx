"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { ProjectForm, type ProjectFormValues } from "@/components/project-form";
import { ProjectTabs } from "@/components/project-tabs";
import { ApiError, api } from "@/lib/api";
import type { Project } from "@/lib/projects";

export default function EditProjectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ project: Project }>(`/api/projects/${params.id}`)
      .then((body) => setProject(body.project))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/edit`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load this project.");
      });
  }, [params.id]);

  async function onSubmit(values: ProjectFormValues) {
    await api(`/api/projects/${params.id}`, { method: "PATCH", body: JSON.stringify(values) });
    router.push(`/projects/${params.id}`);
    router.refresh();
  }

  if (error) return <p className="text-destructive">{error}</p>;
  if (!project) return <p className="text-sm text-muted-foreground">Loading project…</p>;

  return (
    <div>
      <PageTitle title={`Edit project, ${project.name}`} />
      <ProjectTabs projectId={project.id} projectName={project.name} />
      <h1 className="mt-6 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Edit project</h1>
      <div className="mt-8">
        <ProjectForm
          submitLabel="Save changes"
          initial={{
            name: project.name,
            summary: project.summary ?? "",
            description: project.description ?? "",
            status: project.status,
            visibility: project.visibility,
          }}
          onSubmit={onSubmit}
        />
      </div>
    </div>
  );
}
