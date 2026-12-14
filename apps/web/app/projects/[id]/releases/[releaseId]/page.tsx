"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { ProjectTabs } from "@/components/project-tabs";
import { DangerMenu } from "@/components/ui/alert-dialog";
import { PublishDialog } from "@/components/release-form";
import { queueReleasePublish } from "@/components/release-publish-queue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { featureStatusLabel, formatDay, type FeatureStatus } from "@/lib/features";
import { Markdown } from "@/lib/markdown";
import { releaseStatusLabel, type Release, type ReleaseFeature, type ReleaseTicket } from "@/lib/releases";
import { ticketTypeLabel, type TicketType } from "@/lib/tickets";

type Detail = {
  release: Release;
  features: ReleaseFeature[];
  tickets: ReleaseTicket[];
};

export default function ReleasePage() {
  const params = useParams<{ id: string; releaseId: string }>();
  const router = useRouter();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [name, setName] = useState("Project");
  const [shared, setShared] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ project: { name: string; visibility: "internal" | "shared" } }>(`/api/projects/${params.id}`),
      api<Detail>(`/api/projects/${params.id}/releases/${params.releaseId}`),
    ])
      .then(([projectBody, releaseBody]) => {
        setName(projectBody.project.name);
        setShared(projectBody.project.visibility === "shared");
        setDetail(releaseBody);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/releases/${params.releaseId}`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load this release.");
      });
  }, [params.id, params.releaseId]);

  async function onDelete() {
    if (!detail) return;
    await api(`/api/projects/${params.id}/releases/${params.releaseId}`, { method: "DELETE" });
    router.push(`/projects/${params.id}/releases`);
    router.refresh();
  }

  async function onArchive() {
    await api(`/api/projects/${params.id}/releases/${params.releaseId}/archive`, { method: "POST" });
    router.push(`/projects/${params.id}/releases`);
    router.refresh();
  }

  async function onPublish() {
    if (!detail) return;
    setPending(true);
    setActionError(null);
    try {
      const body = await api<Detail>(`/api/projects/${params.id}/releases/${params.releaseId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "scheduled" }),
      });
      if (body?.release) setDetail(body);
      queueReleasePublish({ projectId: params.id, releaseId: params.releaseId, label: `${detail.release.version}${detail.release.name ? ` ${detail.release.name}` : ""}` });
      setPublishOpen(false);
    } catch (caught) {
      setPublishOpen(false);
      setActionError(caught instanceof Error ? caught.message : "Could not publish this release.");
    } finally {
      setPending(false);
    }
  }

  if (error) {
    return (
      <div>
        <ProjectTabs projectId={params.id} projectName={name} />
        <p className="mt-6 text-destructive">{error}</p>
      </div>
    );
  }
  if (!detail) return <p className="text-sm text-muted-foreground">Loading release…</p>;

  const { release } = detail;

  return (
    <article>
      <PageTitle title={`${release.version}${release.name ? ` ${release.name}` : ""}, ${name}`} />
      <ProjectTabs projectId={params.id} projectName={name} />
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{name}</p>
          <h1 className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">
            {release.version}
            {release.name ? ` ${release.name}` : ""}
          </h1>
        </div>
        {canWrite(role) ? (
          <div className="flex flex-wrap gap-2">
            {release.status !== "released" ? (
              <Button type="button" onClick={() => setPublishOpen(true)}>
                Publish {release.version}
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href={`/projects/${params.id}/releases/${release.id}/edit`}>Edit</Link>
            </Button>
            <DangerMenu
              title={`Delete ${release.version}?`}
              description={`This permanently deletes ${release.version}${release.name ? ` ${release.name}` : ""}. It cannot be undone.`}
              phrase={release.version}
              consequences={[
                `${detail.features.length} ${detail.features.length === 1 ? "feature" : "features"}`,
                `${detail.tickets.length} ${detail.tickets.length === 1 ? "ticket" : "tickets"}`,
              ]}
              confirmLabel="Delete forever"
              onArchive={() => void onArchive()}
              archiveLabel="Archive release"
              onConfirm={() => void onDelete()}
            />
          </div>
        ) : null}
      </div>
      {actionError ? <p className="mt-3 text-sm text-destructive">{actionError}</p> : null}
      <PublishDialog
        open={publishOpen}
        version={release.version}
        name={release.name ?? ""}
        featureCount={detail.features.length}
        projectId={params.id}
        shared={shared}
        pending={pending}
        onOpenChange={(open) => {
          if (!pending) setPublishOpen(open);
        }}
        onPublish={() => void onPublish()}
      />
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge tone={release.status}>{releaseStatusLabel[release.status]}</Badge>
        <span>{releaseWhen(release)}</span>
        <span>By {release.authorName}</span>
      </div>

      <section className="mt-8 max-w-2xl">
        {release.notes ? <Markdown source={release.notes} /> : <p className="text-muted-foreground">No notes yet.</p>}
      </section>

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Features</h2>
        {detail.features.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No features attached.</p> : null}
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {detail.features.map((feature) => (
            <li key={feature.id}>
              <Link
                href={`/projects/${params.id}/features/${feature.id}`}
                className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-sm hover:bg-card"
              >
                <span className="font-medium">{feature.title}</span>
                <span className="text-muted-foreground">{featureStatusLabel[feature.status as FeatureStatus]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Tickets</h2>
        {detail.tickets.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No tickets attached.</p> : null}
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {detail.tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link
                href={`/projects/${params.id}/tickets/${ticket.id}`}
                className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-sm hover:bg-card"
              >
                <span className="font-medium">{ticket.title}</span>
                <span className="text-muted-foreground">{ticketTypeLabel[ticket.type as TicketType]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}

function releaseWhen(release: Release) {
  if (release.releaseDate) return formatDay(release.releaseDate);
  if (release.releasedAt) return formatDay(release.releasedAt.slice(0, 10));
  return "No date";
}
