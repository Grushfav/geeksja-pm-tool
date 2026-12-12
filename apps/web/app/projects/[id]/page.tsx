"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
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
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const body = await api<{ project: Project; attachments: Attachment[] }>(`/api/projects/${params.id}`);
    setProject(body.project);
    setFiles(body.attachments);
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
    if (!project || !window.confirm(`Delete ${project.name}? This cannot be undone.`)) return;
    await api(`/api/projects/${project.id}`, { method: "DELETE" });
    router.push("/projects");
    router.refresh();
  }

  if (error) return <p className="text-destructive">{error}</p>;
  if (!project) return <p className="text-sm text-muted-foreground">Loading project…</p>;

  return (
    <article>
      <Link href="/projects" className="text-sm text-muted-foreground hover:text-foreground">
        All projects
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl tracking-tight">{project.name}</h1>
          <p className="mt-2 text-muted-foreground">{project.summary || "No summary yet."}</p>
        </div>
        {canWrite(role) ? (
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={`/projects/${project.id}/edit`}>Edit</Link>
            </Button>
            <Button variant="destructive" type="button" onClick={onDelete}>
              Delete
            </Button>
          </div>
        ) : null}
      </div>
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
        <h2 className="font-serif text-2xl">Files</h2>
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
