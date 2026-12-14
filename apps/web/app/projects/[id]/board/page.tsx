"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { KanbanBoard } from "@/components/kanban-board";
import { PageTitle } from "@/components/page-title";
import { ProjectTabs } from "@/components/project-tabs";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { RoadmapColumn } from "@/lib/features";

export default function ProjectBoardPage() {
  const params = useParams<{ id: string }>();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [name, setName] = useState("Project");
  const [columns, setColumns] = useState<RoadmapColumn[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editable = !isPending && canWrite(role);

  useEffect(() => {
    api<{ project: { name: string }; columns: RoadmapColumn[] }>(`/api/projects/${params.id}/board`)
      .then((body) => {
        setName(body.project.name);
        setColumns(body.columns);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/board`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load the board.");
      });
  }, [params.id]);

  return (
    <div>
      <PageTitle title={`Board, ${name}`} />
      <ProjectTabs projectId={params.id} projectName={name} />
      <h1 className="mt-6 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Board</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        {editable
          ? `${name}, in the order you leave it. Drag a card, or use Move. On a phone the columns stack, so a drag does not fight the sideways scroll.`
          : `${name}, in the order the team left it. This board is read only.`}
      </p>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {columns === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading board…</p> : null}
      {columns ? <KanbanBoard projectId={params.id} columns={columns} editable={editable} /> : null}
    </div>
  );
}
