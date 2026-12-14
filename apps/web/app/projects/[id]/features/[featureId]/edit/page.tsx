"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FeatureForm, type FeatureFormValues } from "@/components/feature-form";
import { ProjectTabs } from "@/components/project-tabs";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Feature, Member } from "@/lib/features";
import type { Project } from "@/lib/projects";

export default function EditFeaturePage() {
  const params = useParams<{ id: string; featureId: string }>();
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projectName, setProjectName] = useState("Project");
  const [feature, setFeature] = useState<Feature | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ project: Project }>(`/api/projects/${params.id}`),
      api<{ feature: Feature }>(`/api/projects/${params.id}/features/${params.featureId}`),
      api<{ members: Member[] }>("/api/members"),
    ])
      .then(([projectBody, featureBody, memberBody]) => {
        setProjectName(projectBody.project.name);
        setFeature(featureBody.feature);
        setMembers(memberBody.members);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/features/${params.featureId}/edit`;
          return;
        }
        if (caught instanceof ApiError && caught.status === 403) {
          setDenied(true);
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load this feature.");
      });
  }, [params.id, params.featureId]);

  async function onSubmit(values: FeatureFormValues) {
    await api(`/api/projects/${params.id}/features/${params.featureId}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: values.title,
        description: values.description,
        status: values.status,
        priority: values.priority,
        targetDate: values.targetDate || null,
        assigneeId: values.assigneeId || null,
      }),
    });
    router.push(`/projects/${params.id}/features/${params.featureId}`);
    router.refresh();
  }

  if (denied || (!isPending && role && !canWrite(role))) {
    return <p className="text-muted-foreground">Features are read-only on projects shared with you.</p>;
  }
  if (error) return <p className="text-destructive">{error}</p>;
  if (!feature) return <p className="text-sm text-muted-foreground">Loading feature…</p>;

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={projectName} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Edit feature</h1>
      <div className="mt-8">
        <FeatureForm
          members={members}
          submitLabel="Save changes"
          initial={{
            title: feature.title,
            description: feature.description ?? "",
            status: feature.status,
            priority: feature.priority,
            targetDate: feature.targetDate ?? "",
            assigneeId: feature.assigneeId ?? "",
          }}
          onSubmit={onSubmit}
        />
      </div>
    </div>
  );
}
