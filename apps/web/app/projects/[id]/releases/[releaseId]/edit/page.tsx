"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ProjectTabs } from "@/components/project-tabs";
import { ReleaseForm, type ReleaseFormValues } from "@/components/release-form";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Feature } from "@/lib/features";
import type { Release, ReleaseFeature, ReleaseTicket } from "@/lib/releases";
import type { Ticket } from "@/lib/tickets";

type Detail = {
  release: Release;
  features: ReleaseFeature[];
  tickets: ReleaseTicket[];
};

export default function EditReleasePage() {
  const params = useParams<{ id: string; releaseId: string }>();
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [name, setName] = useState("Project");
  const [shared, setShared] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ project: { name: string; visibility: "internal" | "shared" } }>(`/api/projects/${params.id}`),
      api<Detail>(`/api/projects/${params.id}/releases/${params.releaseId}`),
      api<{ features: Feature[] }>(`/api/projects/${params.id}/features`),
      api<{ tickets: Ticket[] }>(`/api/projects/${params.id}/tickets`),
    ])
      .then(([projectBody, releaseBody, featureBody, ticketBody]) => {
        setName(projectBody.project.name);
        setShared(projectBody.project.visibility === "shared");
        setDetail(releaseBody);
        setFeatures(featureBody.features);
        setTickets(ticketBody.tickets);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/releases/${params.releaseId}/edit`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not open the editor.");
      });
  }, [params.id, params.releaseId]);

  async function onSubmit(values: ReleaseFormValues): Promise<{ release: Release }> {
    const body = await api<{ release: Release }>(`/api/projects/${params.id}/releases/${params.releaseId}`, {
      method: "PATCH",
      body: JSON.stringify(values),
    });
    router.push(`/projects/${params.id}/releases/${params.releaseId}`);
    router.refresh();
    return body;
  }

  return (
    <div>
      <ProjectTabs projectId={params.id} projectName={name} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Edit release</h1>
      {!isPending && !canWrite(role) ? (
        <p className="mt-8 text-muted-foreground">
          Release notes are edited by the team.{" "}
          <Link href={`/projects/${params.id}/releases/${params.releaseId}`} className="text-primary hover:underline">
            Back to the release
          </Link>
        </p>
      ) : null}
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {canWrite(role) && detail && features && tickets ? (
        <div className="mt-8">
          <ReleaseForm
            projectId={params.id}
            features={features}
            tickets={tickets}
            submitLabel="Save release"
            shared={shared}
            initial={{
              version: detail.release.version,
              name: detail.release.name ?? "",
              releaseDate: detail.release.releaseDate ?? "",
              status: detail.release.status,
              notes: detail.release.notes,
              featureIds: detail.release.featureIds ?? detail.features.map((feature) => feature.id),
              ticketIds: detail.release.ticketIds ?? detail.tickets.map((ticket) => ticket.id),
            }}
            onSubmit={onSubmit}
          />
        </div>
      ) : null}
      {canWrite(role) && !detail && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading editor…</p> : null}
    </div>
  );
}
