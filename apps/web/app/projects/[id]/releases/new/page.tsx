"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ProjectTabs } from "@/components/project-tabs";
import { ReleaseForm, type ReleaseFormValues } from "@/components/release-form";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Feature } from "@/lib/features";
import type { Release } from "@/lib/releases";
import type { Ticket } from "@/lib/tickets";

export default function NewReleasePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [name, setName] = useState("Project");
  const [shared, setShared] = useState<boolean | null>(null);
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ project: { name: string; visibility: "internal" | "shared" } }>(`/api/projects/${params.id}`),
      api<{ features: Feature[] }>(`/api/projects/${params.id}/features`),
      api<{ tickets: Ticket[] }>(`/api/projects/${params.id}/tickets`),
    ])
      .then(([projectBody, featureBody, ticketBody]) => {
        setName(projectBody.project.name);
        setShared(projectBody.project.visibility === "shared");
        setFeatures(featureBody.features);
        setTickets(ticketBody.tickets);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/releases/new`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not open the editor.");
      });
  }, [params.id]);

  async function onSubmit(values: ReleaseFormValues): Promise<Release> {
    const body = await api<{ release: Release }>(`/api/projects/${params.id}/releases`, {
      method: "POST",
      body: JSON.stringify(values),
    });
    router.push(`/projects/${params.id}/releases/${body.release.id}`);
    router.refresh();
    return body.release;
  }

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={name} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">New release</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        Draft the notes, then mark it Released when it should go out.
      </p>
      {!isPending && !canWrite(role) ? (
        <p className="mt-8 text-muted-foreground">
          Release notes are edited by the team.{" "}
          <Link href={`/projects/${params.id}/releases`} className="text-primary hover:underline">
            Back to releases
          </Link>
        </p>
      ) : null}
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {canWrite(role) && features && tickets ? (
        <div className="mt-8">
          <ReleaseForm
            projectId={params.id}
            features={features}
            tickets={tickets}
            submitLabel="Create release"
            shared={shared}
            onSubmit={onSubmit}
          />
        </div>
      ) : null}
      {canWrite(role) && !features && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading editor…</p> : null}
    </div>
  );
}
