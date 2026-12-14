"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { InviteDialog, type InviteProject } from "@/components/invite-dialog";
import { PageTitle } from "@/components/page-title";
import { ProjectAccess } from "@/components/project-access";
import { ProjectHero } from "@/components/project-tabs";
import { WelcomeTour } from "@/components/welcome-tour";
import { DangerMenu } from "@/components/ui/alert-dialog";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { featureStatusLabel, formatDay, type Feature, type FeatureStatus, type FeatureUpdate } from "@/lib/features";
import {
  checklistFor,
  currentStage,
  localDay,
  nextCountdown,
  openTickets,
  stageLead,
  stageMarks,
  waitingOnClient,
} from "@/lib/overview";
import {
  formatSize,
  formatWhen,
  statusLabel,
  visibilityLabel,
  type Attachment,
  type Project,
} from "@/lib/projects";
import { releaseStatusLabel, type Release } from "@/lib/releases";
import { ticketStatusLabel, type Ticket } from "@/lib/tickets";

export default function ProjectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [updates, setUpdates] = useState<FeatureUpdate[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [releases, setReleases] = useState<Release[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteProjects, setInviteProjects] = useState<InviteProject[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [body, featureBody, updateBody, ticketBody, releaseBody] = await Promise.all([
      api<{ project: Project; attachments: Attachment[] }>(`/api/projects/${params.id}`),
      api<{ features: Feature[] }>(`/api/projects/${params.id}/features`),
      api<{ updates: FeatureUpdate[] }>(`/api/projects/${params.id}/updates?limit=4`),
      api<{ tickets: Ticket[] }>(`/api/projects/${params.id}/tickets`),
      api<{ releases: Release[] }>(`/api/projects/${params.id}/releases`),
    ]);
    setProject(body.project);
    setFiles(body.attachments);
    setFeatures(featureBody.features);
    setUpdates(updateBody.updates);
    setTickets(ticketBody.tickets);
    setReleases(releaseBody.releases);
  }, [params.id]);

  useEffect(() => {
    load().catch((caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        window.location.href = `/login?next=/projects/${params.id}`;
        return;
      }
      setError(caught instanceof Error ? caught.message : "Could not load this project.");
    });
  }, [load, params.id]);

  async function onUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setUploadError(null);
    try {
      await api(`/api/projects/${params.id}/attachments`, { method: "POST", body: data });
      form.reset();
      await load();
    } catch (caught) {
      setUploadError(caught instanceof Error ? caught.message : "Could not upload the file.");
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    if (!project) return;
    await api(`/api/projects/${project.id}`, { method: "DELETE" });
    router.push("/projects");
    router.refresh();
  }

  async function onArchive() {
    if (!project || project.status === "archived") return;
    setActionError(null);
    try {
      const body = await api<{ project: Project }>(`/api/projects/${project.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: project.name,
          summary: project.summary ?? "",
          description: project.description ?? "",
          status: "archived",
          visibility: project.visibility,
        }),
      });
      setProject(body.project);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "Could not archive this project.");
    }
  }

  if (error) return <p className="text-destructive" role="alert">{error}</p>;
  if (!project) return <p className="text-sm text-muted-foreground" role="status">Loading project…</p>;

  const stage = currentStage(features);
  const marks = stageMarks(features);
  const countdown = nextCountdown(releases, localDay());
  const openCount = features.filter((feature) => feature.status !== "released").length;
  const waiting = waitingOnClient(tickets);
  const open = openTickets(tickets);
  const checklist = checklistFor(releases, features);
  const latest = updates[0] ?? null;
  const client = role === "client";
  const waitingTitle = client ? "Waiting on you" : "Waiting on the client";
  const waitingEmpty = client ? "Nothing is waiting on you." : "Nothing is waiting on the client.";
  const shownChecklist = checklist.items.slice(0, 8);
  const moreChecklist = checklist.items.length - shownChecklist.length;
  const shownOpen = open.slice(0, 6);

  return (
    <article>
      <PageTitle title={`Overview, ${project.name}`} />
      <ProjectHero
        projectId={project.id}
        projectName={project.name}
        stage={stage}
        marks={marks}
        lead={stageLead(stage, openCount)}
        summary={project.summary}
        countdown={countdown}
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge tone={project.status}>{statusLabel[project.status]}</Badge>
          <Badge tone={project.visibility}>{visibilityLabel[project.visibility]}</Badge>
          <span>Kept by {project.ownerName}</span>
          <span>Updated {formatWhen(project.updatedAt)}</span>
        </div>
        {role === "admin" || canWrite(role) ? (
          <div className="flex flex-wrap gap-2">
            {role === "admin" ? (
              <Button
                type="button"
                onClick={() => {
                  api<{ projects: InviteProject[] }>("/api/projects")
                    .then((body) => setInviteProjects(body.projects))
                    .catch(() => setInviteProjects([{ id: project.id, name: project.name }]));
                  setInviteOpen(true);
                }}
              >
                Invite people
              </Button>
            ) : null}
            {canWrite(role) ? (
              <>
                <Button asChild variant="outline">
                  <Link href={`/projects/${project.id}/edit`}>Edit</Link>
                </Button>
                <DangerMenu
                  label="More"
                  title={`Delete ${project.name}?`}
                  description={`This permanently deletes ${project.name} and everything in it. It cannot be undone.`}
                  phrase={project.name}
                  consequences={[
                    `${features.length} ${features.length === 1 ? "feature" : "features"}`,
                    `${releases.length} ${releases.length === 1 ? "release" : "releases"}`,
                    `${tickets.length} ${tickets.length === 1 ? "ticket" : "tickets"}`,
                    `${files.length} ${files.length === 1 ? "file" : "files"}`,
                  ]}
                  confirmLabel="Delete forever"
                  onConfirm={() => void onDelete()}
                  onArchive={project.status === "archived" ? undefined : () => void onArchive()}
                  archiveLabel="Archive project"
                />
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {actionError ? <p className="mt-3 text-sm text-destructive">{actionError}</p> : null}
      {project.description ? <p className="mt-4 max-w-3xl leading-relaxed whitespace-pre-wrap">{project.description}</p> : null}
      <WelcomeTour enabled={role === "client"} />
      {role === "admin" ? <ProjectAccess projectId={project.id} shared={project.visibility === "shared"} /> : null}
      {role === "admin" ? (
        <InviteDialog
          open={inviteOpen}
          projects={inviteProjects}
          initialProjectId={project.id}
          onClose={() => setInviteOpen(false)}
          onSent={() => undefined}
        />
      ) : null}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="grid gap-4 lg:grid-cols-3">
        <section
          aria-labelledby="waiting-heading"
          className={waiting.length > 0 ? "rounded-[24px] bg-mango p-5 text-on-fill lg:p-6" : "rounded-[24px] bg-card p-5 lg:p-6"}
        >
          <h2 id="waiting-heading" className="font-display text-[24px] font-bold">
            {waitingTitle}
          </h2>
          {waiting.length === 0 ? <p className="mt-2 text-[15px] text-muted-foreground">{waitingEmpty}</p> : null}
          {waiting.length > 0 ? (
            <p className="mt-1 text-[15px]">
              {waiting.length === 1 ? "One ticket needs an answer." : `${waiting.length} tickets need an answer.`}
            </p>
          ) : null}
          <ul className="mt-4 grid gap-2">
            {waiting.slice(0, 5).map((ticket) => (
              <li key={ticket.id}>
                <Link
                  href={`/projects/${project.id}/tickets/${ticket.id}`}
                  className="flex min-h-14 items-center gap-3 rounded-2xl bg-white/80 px-3.5 py-3 text-on-fill hover:bg-white"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{ticket.title}</span>
                    <span className="block text-[13px]">From {ticket.authorName}</span>
                  </span>
                  <Chevron />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="latest-update" aria-labelledby="update-heading" className="min-w-0 rounded-[24px] bg-card p-5 lg:col-span-2 lg:p-6">
          {latest ? (
            <>
              <div className="flex items-center gap-3">
                <Avatar name={latest.authorName} size={40} />
                <div className="leading-tight">
                  <p className="text-[15px] font-bold">{latest.authorName}</p>
                  <p className="text-[13px] text-ink-3">Update, {formatWhen(latest.createdAt)}</p>
                </div>
              </div>
              <h2 id="update-heading" className="font-display mt-4 text-[26px] leading-tight font-bold break-words">
                {latest.featureTitle}
              </h2>
              <p className="mt-3 max-w-[64ch] text-[16px] leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
                {latest.body}
              </p>
              <Link
                href={`/projects/${project.id}/features/${latest.featureId}`}
                className="mt-4 inline-flex h-11 items-center text-[15px] font-semibold text-primary"
              >
                View feature
              </Link>
              {updates.length > 1 ? (
                <ul className="mt-4 grid gap-2 border-t border-border pt-3">
                  {updates.slice(1).map((update) => (
                    <li key={update.id}>
                      <Link href={`/projects/${project.id}/features/${update.featureId}`} className="text-[15px] font-medium hover:text-primary">
                        {update.featureTitle}
                      </Link>
                      <span className="text-[13px] text-ink-3"> · {formatWhen(update.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <>
              <h2 id="update-heading" className="font-display text-[22px] font-bold">
                Latest update
              </h2>
              <p className="mt-3 text-[15px] text-muted-foreground">No progress posted yet.</p>
            </>
          )}
        </section>

        <section aria-labelledby="checklist-heading" className="min-w-0 rounded-[24px] bg-card p-5 lg:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="checklist-heading" className="font-display text-[22px] font-bold break-words">
              {checklist.title}
            </h2>
            {checklist.total > 0 ? (
              <span className="text-[14px] font-semibold text-muted-foreground">
                {checklist.done}/{checklist.total} ready
              </span>
            ) : null}
          </div>
          {checklist.status ? (
            <div className="mt-2">
              <Badge tone={checklist.status}>{releaseStatusLabel[checklist.status]}</Badge>
            </div>
          ) : null}
          {checklist.releaseDate ? <p className="mt-2 text-[14px] text-muted-foreground">Target {formatDay(checklist.releaseDate)}</p> : null}
          {checklist.total > 0 ? (
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full bg-mint" style={{ width: `${(checklist.done / checklist.total) * 100}%` }} />
            </div>
          ) : (
            <p className="mt-3 text-[15px] text-muted-foreground">{checklist.empty}</p>
          )}
          <ul className="mt-4 grid gap-2">
            {shownChecklist.map((feature) => (
              <li key={feature.id}>
                <Link
                  href={`/projects/${project.id}/features/${feature.id}`}
                  className="flex min-h-11 items-center gap-3 rounded-2xl bg-muted px-3 py-2"
                >
                  <span className="min-w-0 flex-1 text-[15px] font-medium">{feature.title}</span>
                  <Badge tone={feature.status}>{featureStatusLabel[feature.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
          {moreChecklist > 0 ? (
            <Link href={`/projects/${project.id}/roadmap`} className="mt-3 inline-flex h-11 items-center text-[14px] font-semibold text-primary">
              {moreChecklist} more on the roadmap
            </Link>
          ) : null}
        </section>

        <section id="open-tickets" aria-labelledby="tickets-heading" className="min-w-0 rounded-[24px] bg-card p-5 lg:col-span-2 lg:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="tickets-heading" className="font-display text-[22px] font-bold">
              Open tickets
            </h2>
            <Button asChild variant="ink" size="sm" className="ml-auto">
              <Link href={`/projects/${project.id}/tickets/new`}>New ticket</Link>
            </Button>
          </div>
          {shownOpen.length === 0 ? <p className="mt-3 text-[15px] text-muted-foreground">No open tickets.</p> : null}
          <ul className="mt-2">
            {shownOpen.map((ticket) => (
              <li key={ticket.id} className="border-t border-border first:border-0">
                <Link href={`/projects/${project.id}/tickets/${ticket.id}`} className="block py-3">
                  <span className="block text-[15px] font-semibold">{ticket.title}</span>
                  <span className="mt-1.5 inline-flex">
                    <Badge tone={ticket.status}>{ticketStatusLabel[ticket.status]}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {open.length > shownOpen.length ? (
            <Link href={`/projects/${project.id}/tickets`} className="inline-flex h-11 items-center text-[14px] font-semibold text-primary">
              All tickets
            </Link>
          ) : null}
        </section>
      </div>
      <ProgressRail marks={marks} released={features.filter((feature) => feature.status === "released").length} total={features.length} />
      </div>

      <section className="mt-4 rounded-[24px] bg-card p-5 lg:p-6" aria-labelledby="files-heading">
        <h2 id="files-heading" className="font-display text-[22px] font-bold">
          Files
        </h2>
        {files.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No files on this project yet.</p> : null}
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-sm">
              <a className="font-medium text-primary underline-offset-4 hover:underline" href={`/api/attachments/${file.id}`}>
                {file.filename}
              </a>
              <span className="text-muted-foreground">
                {formatSize(file.size)} · {formatWhen(file.createdAt)}
              </span>
            </li>
          ))}
        </ul>
        {canWrite(role) ? (
          <form onSubmit={onUpload} className="mt-5 flex flex-wrap items-center gap-3">
            <label className="text-sm">
              <span className="sr-only">Upload a file</span>
              <input name="file" type="file" required accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain" />
            </label>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Uploading…" : "Upload"}
            </Button>
            {uploadError ? <p className="text-sm text-destructive" role="alert">{uploadError}</p> : null}
          </form>
        ) : null}
      </section>
    </article>
  );
}

function ProgressRail({
  marks,
  released,
  total,
}: {
  marks: { status: FeatureStatus; count: number; state: string }[];
  released: number;
  total: number;
}) {
  const percent = total === 0 ? 0 : Math.round((released / total) * 100);
  return (
    <aside className="rounded-[24px] bg-card p-5 lg:sticky lg:top-20 lg:p-6" aria-labelledby="progress-heading">
      <h2 id="progress-heading" className="font-display text-[22px] font-bold">
        Progress
      </h2>
      <p className="mt-2 text-[15px] text-muted-foreground">
        {total === 0 ? "No features yet." : `${released} of ${total} released.`}
      </p>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full bg-mint" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 text-[13px] font-semibold text-ink-3">{percent}%</p>
      <ol className="mt-4 grid gap-2">
        {marks.map((mark) => (
          <li key={mark.status} className="flex items-center justify-between gap-3 text-[15px]">
            <span className="font-medium">{featureStatusLabel[mark.status]}</span>
            <span className="text-ink-3">{mark.count}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function Chevron() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
