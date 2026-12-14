"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FeatureForm, type FeatureFormValues } from "@/components/feature-form";
import { ProjectTabs } from "@/components/project-tabs";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Feature, Member } from "@/lib/features";
import type { Project } from "@/lib/projects";

export default function NewFeaturePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projectName, setProjectName] = useState("Project");
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ project: Project }>(`/api/projects/${params.id}`),
      api<{ members: Member[] }>("/api/members"),
    ])
      .then(([projectBody, memberBody]) => {
        setProjectName(projectBody.project.name);
        setMembers(memberBody.members);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/features/new`;
          return;
        }
        if (caught instanceof ApiError && caught.status === 403) {
          setDenied(true);
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not open the form.");
      });
  }, [params.id]);

  async function onSubmit(values: FeatureFormValues) {
    const body = await api<{ feature: Feature }>(`/api/projects/${params.id}/features`, {
      method: "POST",
      body: JSON.stringify({
        title: values.title,
        description: values.description,
        status: values.status,
        priority: values.priority,
        targetDate: values.targetDate || null,
        assigneeId: values.assigneeId || null,
      }),
    });
    router.push(`/projects/${params.id}/features/${body.feature.id}`);
    router.refresh();
  }

  if (denied || (!isPending && role && !canWrite(role))) {
    return <p className="text-muted-foreground">Features are read-only on projects shared with you.</p>;
  }
  if (error) return <p className="text-destructive">{error}</p>;

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={projectName} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">New feature</h1>
      <p className="mt-2 text-muted-foreground">
        <Link href={`/projects/${params.id}/features`} className="hover:text-foreground">
          Back to features
        </Link>
      </p>
      <div className="mt-8">
        <FeatureForm members={members} submitLabel="Add feature" onSubmit={onSubmit} />
      </div>
    </div>
  );
}
