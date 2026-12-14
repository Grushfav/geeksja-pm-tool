"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CommentThread } from "@/components/comment-thread";
import { FeatureMeta } from "@/components/feature-meta";
import { ProjectTabs } from "@/components/project-tabs";
import { PageTitle } from "@/components/page-title";
import { DangerMenu } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { wasEdited, type Comment, type Feature, type FeatureUpdate } from "@/lib/features";
import { formatWhen, type Project } from "@/lib/projects";

type Detail = {
  feature: Feature;
  updates: Array<FeatureUpdate & { comments: Comment[] }>;
  comments: Comment[];
};

export default function FeaturePage() {
  const params = useParams<{ id: string; featureId: string }>();
  const router = useRouter();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const userId = data?.user?.id ?? null;
  const [projectName, setProjectName] = useState("Project");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updateBody, setUpdateBody] = useState("");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<string | null>(null);
  const [updateDraft, setUpdateDraft] = useState("");

  const load = useCallback(async () => {
    const [projectBody, featureBody] = await Promise.all([
      api<{ project: Project }>(`/api/projects/${params.id}`),
      api<Detail>(`/api/projects/${params.id}/features/${params.featureId}`),
    ]);
    setProjectName(projectBody.project.name);
    setDetail(featureBody);
  }, [params.featureId, params.id]);

  useEffect(() => {
    load().catch((caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        window.location.href = `/login?next=/projects/${params.id}/features/${params.featureId}`;
        return;
      }
      setError(caught instanceof Error ? caught.message : "Could not load this feature.");
    });
  }, [load, params.featureId, params.id]);

  async function onUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setUpdateError(null);
    try {
      await api(`/api/projects/${params.id}/features/${params.featureId}/updates`, {
        method: "POST",
        body: JSON.stringify({ body: updateBody }),
      });
      setUpdateBody("");
      await load();
    } catch (caught) {
      setUpdateError(caught instanceof Error ? caught.message : "Could not post the update.");
    } finally {
      setPending(false);
    }
  }

  async function saveUpdate(updateId: string) {
    setPending(true);
    setUpdateError(null);
    try {
      await api(`/api/projects/${params.id}/features/${params.featureId}/updates/${updateId}`, {
        method: "PATCH",
        body: JSON.stringify({ body: updateDraft }),
      });
      setEditingUpdate(null);
      await load();
    } catch (caught) {
      setUpdateError(caught instanceof Error ? caught.message : "Could not save the update.");
    } finally {
      setPending(false);
    }
  }

  async function deleteUpdate(updateId: string) {
    await api(`/api/projects/${params.id}/features/${params.featureId}/updates/${updateId}`, { method: "DELETE" });
    await load();
  }

  async function commentOnFeature(body: string) {
    await api(`/api/projects/${params.id}/features/${params.featureId}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    await load();
  }

  async function commentOnUpdate(updateId: string, body: string) {
    await api(`/api/projects/${params.id}/features/${params.featureId}/updates/${updateId}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    await load();
  }

  async function editComment(id: string, body: string) {
    await api(`/api/comments/${id}`, { method: "PATCH", body: JSON.stringify({ body }) });
    await load();
  }

  async function deleteComment(id: string) {
    await api(`/api/comments/${id}`, { method: "DELETE" });
    await load();
  }

  async function archiveComment(id: string) {
    await api(`/api/comments/${id}/archive`, { method: "POST" });
    await load();
  }

  async function archiveUpdate(id: string) {
    await api(`/api/projects/${params.id}/features/${params.featureId}/updates/${id}/archive`, { method: "POST" });
    await load();
  }

  async function archiveFeature() {
    await api(`/api/projects/${params.id}/features/${params.featureId}/archive`, { method: "POST" });
    router.push(`/projects/${params.id}/features`);
    router.refresh();
  }

  async function deleteFeature() {
    if (!detail) return;
    await api(`/api/projects/${params.id}/features/${params.featureId}`, { method: "DELETE" });
    router.push(`/projects/${params.id}/features`);
    router.refresh();
  }

  if (error) return <p className="text-destructive">{error}</p>;
  if (!detail) return <p className="text-sm text-muted-foreground">Loading feature…</p>;

  const { feature } = detail;

  return (
    <article>
      <PageTitle title={`${feature.title}, ${projectName}`} />
      <ProjectTabs projectId={params.id} projectName={projectName} />
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">{feature.title}</h1>
        {canWrite(role) ? (
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={`/projects/${params.id}/features/${feature.id}/edit`}>Edit</Link>
            </Button>
            <DangerMenu
              title={`Delete ${feature.title}?`}
              description={`This permanently deletes ${feature.title}. It cannot be undone.`}
              phrase={feature.title}
              consequences={[
                `${detail.updates.length} ${detail.updates.length === 1 ? "update" : "updates"}`,
                `${detail.comments.length + detail.updates.reduce((sum, update) => sum + update.comments.length, 0)} comments`,
              ]}
              confirmLabel="Delete forever"
              onArchive={() => void archiveFeature()}
              archiveLabel="Archive feature"
              onConfirm={() => void deleteFeature()}
            />
          </div>
        ) : null}
      </div>
      <div className="mt-4">
        <FeatureMeta feature={feature} />
      </div>
      {feature.description ? (
        <p className="mt-6 max-w-2xl whitespace-pre-wrap leading-relaxed">{feature.description}</p>
      ) : (
        <p className="mt-6 text-muted-foreground">No description yet.</p>
      )}

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Progress</h2>
        <p className="mt-2 text-sm text-muted-foreground">Newest updates first.</p>
        {canWrite(role) ? (
          <form onSubmit={onUpdate} className="mt-4 grid max-w-xl gap-2">
            <label htmlFor="update-body" className="text-sm font-medium">
              Post an update
            </label>
            <Textarea
              id="update-body"
              value={updateBody}
              onChange={(event) => setUpdateBody(event.target.value)}
              maxLength={8000}
              placeholder="What changed?"
              className="min-h-20"
            />
            {updateError ? <p className="text-sm text-destructive">{updateError}</p> : null}
            <div>
              <Button type="submit" size="sm" disabled={pending || updateBody.trim().length === 0}>
                {pending ? "Posting…" : "Post update"}
              </Button>
            </div>
          </form>
        ) : null}
        {detail.updates.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">No updates yet.</p>
        ) : null}
        <ol className="mt-6 grid gap-6">
          {detail.updates.map((update) => {
            const mine = userId !== null && update.authorId === userId;
            const editing = editingUpdate === update.id;
            return (
              <li key={update.id} className="border-l-2 border-primary/40 pl-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{update.authorName}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatWhen(update.createdAt)}
                    {wasEdited(update.createdAt, update.updatedAt) ? " · Edited" : ""}
                  </span>
                </div>
                {editing ? (
                  <div className="mt-2 grid max-w-xl gap-2">
                    <Textarea value={updateDraft} onChange={(event) => setUpdateDraft(event.target.value)} maxLength={8000} />
                    <div className="flex gap-2">
                      <Button type="button" size="sm" disabled={pending} onClick={() => saveUpdate(update.id)}>
                        Save
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditingUpdate(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 max-w-2xl whitespace-pre-wrap leading-relaxed">{update.body}</p>
                )}
                {!editing && (mine || role === "admin") ? (
                  <div className="mt-2 flex gap-2">
                    {mine ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingUpdate(update.id);
                          setUpdateDraft(update.body);
                        }}
                      >
                        Edit
                      </Button>
                    ) : null}
                    <DangerMenu
                      label="More"
                      variant="ghost"
                      size="sm"
                      title={`Delete the update by ${update.authorName}?`}
                      description={`This permanently deletes the update by ${update.authorName}. It cannot be undone.`}
                      phrase="delete"
                      consequences={[`${update.comments.length} ${update.comments.length === 1 ? "comment" : "comments"}`]}
                      confirmLabel="Delete forever"
                      onArchive={() => void archiveUpdate(update.id)}
                      archiveLabel="Archive update"
                      onConfirm={() => void deleteUpdate(update.id)}
                    />
                  </div>
                ) : null}
                <div className="mt-4">
                  <CommentThread
                    fieldId={`update-comment-${update.id}`}
                    comments={update.comments}
                    userId={userId}
                    isAdmin={role === "admin"}
                    emptyLabel="No comments on this update."
                    onCreate={(body) => commentOnUpdate(update.id, body)}
                    onEdit={editComment}
                    onDelete={deleteComment}
                    onArchive={archiveComment}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mt-12 max-w-xl">
        <h2 className="font-display text-[22px] font-bold leading-tight">Comments</h2>
        <div className="mt-4">
          <CommentThread
            fieldId="feature-comment"
            comments={detail.comments}
            userId={userId}
            isAdmin={role === "admin"}
            onCreate={commentOnFeature}
            onEdit={editComment}
            onDelete={deleteComment}
            onArchive={archiveComment}
          />
        </div>
      </section>
    </article>
  );
}
