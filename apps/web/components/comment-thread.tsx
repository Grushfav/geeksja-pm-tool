"use client";

import { useState, type FormEvent } from "react";
import { DangerMenu } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { wasEdited, type Comment } from "@/lib/features";
import { formatWhen } from "@/lib/projects";

export function CommentThread({
  comments,
  userId,
  isAdmin,
  onCreate,
  onEdit,
  onDelete,
  onArchive,
  emptyLabel = "No comments yet.",
  fieldId,
}: {
  comments: Comment[];
  userId: string | null;
  isAdmin: boolean;
  onCreate: (body: string) => Promise<void>;
  onEdit: (id: string, body: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
  emptyLabel?: string;
  fieldId: string;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await onCreate(body);
      setBody("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not post the comment.");
    } finally {
      setPending(false);
    }
  }

  async function saveEdit(id: string) {
    setPending(true);
    setError(null);
    try {
      await onEdit(id, draft);
      setEditingId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the comment.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4">
      {comments.length === 0 ? <p className="text-sm text-muted-foreground">{emptyLabel}</p> : null}
      <ul className="grid gap-3">
        {comments.map((comment) => {
          const mine = userId !== null && comment.authorId === userId;
          const editing = editingId === comment.id;
          return (
            <li key={comment.id} className="rounded-lg border border-border bg-card px-3 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{comment.authorName}</span>
                <span>
                  {formatWhen(comment.createdAt)}
                  {wasEdited(comment.createdAt, comment.updatedAt) ? " · Edited" : ""}
                </span>
              </div>
              {editing ? (
                <div className="mt-2 grid gap-2">
                  <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={8000} />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={pending} onClick={() => saveEdit(comment.id)}>
                      Save
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{comment.body}</p>
              )}
              {!editing && (mine || isAdmin) ? (
                <div className="mt-2 flex gap-2">
                  {mine ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingId(comment.id);
                        setDraft(comment.body);
                      }}
                    >
                      Edit
                    </Button>
                  ) : null}
                  {mine || isAdmin ? (
                    <DangerMenu
                      variant="ghost"
                      size="sm"
                      title={`Delete the comment by ${comment.authorName}?`}
                      description={`This permanently deletes the comment by ${comment.authorName}. It cannot be undone.`}
                      phrase="delete"
                      consequences={["1 comment"]}
                      confirmLabel="Delete forever"
                      onArchive={() => void onArchive(comment.id)}
                      archiveLabel="Archive comment"
                      onConfirm={() => void onDelete(comment.id)}
                    />
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <form onSubmit={submit} className="grid gap-2">
        <label className="text-sm font-medium" htmlFor={fieldId}>
          Comment
        </label>
        <Textarea
          id={fieldId}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={8000}
          placeholder="Add a comment"
          className="min-h-20"
        />
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div>
          <Button type="submit" size="sm" disabled={pending || body.trim().length === 0}>
            {pending ? "Posting…" : "Post comment"}
          </Button>
        </div>
      </form>
    </div>
  );
}
