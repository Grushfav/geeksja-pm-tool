"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { InviteDialog, type InviteProject } from "@/components/invite-dialog";
import { PageTitle } from "@/components/page-title";
import { ProjectAccess } from "@/components/project-access";
import { ProjectTabs } from "@/components/project-tabs";
import { WelcomeTour } from "@/components/welcome-tour";
import { ConfirmButton } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { featureStatusLabel, type Feature, type FeatureUpdate } from "@/lib/features";
import {
  formatSize,
  formatWhen,
  statusLabel,
  visibilityLabel,
  type Attachment,
  type Project,
} from "@/lib/projects";

export default function ProjectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [updates, setUpdates] = useState<FeatureUpdate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteProjects, setInviteProjects] = useState<InviteProject[]>([]);

  const load = useCallback(async () => {
    const [body, featureBody, updateBody] = await Promise.all([
      api<{ project: Project; attachments: Attachment[] }>(`/api/projects/${params.id}`),
      api<{ features: Feature[] }>(`/api/projects/${params.id}/features`),
      api<{ updates: FeatureUpdate[] }>(`/api/projects/${params.id}/updates?limit=8`),
    ]);
    setProject(body.project);
    setFiles(body.attachments);
    setFeatures(featureBody.features);
    setUpdates(updateBody.updates);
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

  if (error) return <p className="text-destructive">{error}</p>;
  if (!project) return <p className="text-sm text-muted-foreground">Loading project…</p>;

  return (
    <article>
      <PageTitle title={`Overview, ${project.name}`} />
      <ProjectTabs projectId={project.id} projectName={project.name} titleAs="h1" />
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-muted-foreground">{project.summary || "No summary yet."}</p>
        {role === "admin" || canWrite(role) ? (
          <div className="flex gap-2">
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
                <ConfirmButton
                  label="Delete"
                  title="Delete this project?"
                  description={`Delete ${project.name}? This cannot be undone.`}
                  onConfirm={() => void onDelete()}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </div>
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
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge tone={project.status}>{statusLabel[project.status]}</Badge>
        <Badge tone={project.visibility}>{visibilityLabel[project.visibility]}</Badge>
        <span>Kept by {project.ownerName}</span>
        <span>Updated {formatWhen(project.updatedAt)}</span>
      </div>
      {project.description ? (
        <p className="mt-8 max-w-2xl whitespace-pre-wrap leading-relaxed">{project.description}</p>
      ) : (
        <p className="mt-8 text-muted-foreground">No description yet.</p>
      )}

      <section className="mt-12">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-[22px] font-bold leading-tight">Features</h2>
          <Link href={`/projects/${project.id}/features`} className="text-sm text-primary hover:underline">
            {features.length} total
          </Link>
        </div>
        {features.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No features yet.</p> : null}
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {features.slice(0, 5).map((feature) => (
            <li key={feature.id}>
              <Link
                href={`/projects/${project.id}/features/${feature.id}`}
                className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-sm hover:bg-card"
              >
                <span className="font-medium">{feature.title}</span>
                <span className="text-muted-foreground">
                  {featureStatusLabel[feature.status]}
                  {feature.release ? ` · ${feature.release.version}` : ""}
                  {feature.assigneeName ? ` · ${feature.assigneeName}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Recent updates</h2>
        {updates.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No progress posted yet.</p> : null}
        <ul className="mt-4 grid gap-4">
          {updates.map((update) => (
            <li key={update.id} className="border-l-2 border-primary/40 pl-4">
              <p className="text-sm text-muted-foreground">
                <Link href={`/projects/${project.id}/features/${update.featureId}`} className="font-medium text-foreground hover:text-primary">
                  {update.featureTitle}
                </Link>
                {" · "}
                {update.authorName} · {formatWhen(update.createdAt)}
              </p>
              <p className="mt-1 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed">{update.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Files</h2>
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
            {uploadError ? <p className="text-sm text-destructive">{uploadError}</p> : null}
          </form>
        ) : null}
      </section>
    </article>
  );
}
