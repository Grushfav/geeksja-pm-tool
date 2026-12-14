"use client";

import { useRouter } from "next/navigation";
import { ProjectForm, type ProjectFormValues } from "@/components/project-form";
import { api } from "@/lib/api";
import type { Project } from "@/lib/projects";

export default function NewProjectPage() {
  const router = useRouter();

  async function onSubmit(values: ProjectFormValues) {
    const body = await api<{ project: Project }>("/api/projects", {
      method: "POST",
      body: JSON.stringify(values),
    });
    router.push(`/projects/${body.project.id}`);
    router.refresh();
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">New project</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        Start with a name and who should see it. Internal projects stay with members.
      </p>
      <div className="mt-8">
        <ProjectForm submitLabel="Create project" onSubmit={onSubmit} />
      </div>
    </div>
  );
}
