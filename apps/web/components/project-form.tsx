"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  projectStatuses,
  projectVisibilities,
  statusLabel,
  visibilityLabel,
  type ProjectStatus,
  type ProjectVisibility,
} from "@/lib/projects";

export type ProjectFormValues = {
  name: string;
  summary: string;
  description: string;
  status: ProjectStatus;
  visibility: ProjectVisibility;
};

export function ProjectForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: Partial<ProjectFormValues>;
  submitLabel: string;
  onSubmit: (values: ProjectFormValues) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        name: String(form.get("name") ?? ""),
        summary: String(form.get("summary") ?? ""),
        description: String(form.get("description") ?? ""),
        status: String(form.get("status") ?? "draft") as ProjectStatus,
        visibility: String(form.get("visibility") ?? "internal") as ProjectVisibility,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the project.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid max-w-xl gap-5">
      <div className="grid gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required minLength={2} maxLength={120} defaultValue={initial?.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="summary">Summary</Label>
        <Input
          id="summary"
          name="summary"
          maxLength={280}
          defaultValue={initial?.summary}
          placeholder="One line a client can understand"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="description">Description</Label>
        <Textarea id="description" name="description" defaultValue={initial?.description} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="status">Status</Label>
          <select
            id="status"
            name="status"
            defaultValue={initial?.status ?? "draft"}
            className="h-12 rounded-md border border-input bg-card px-4 text-base"
          >
            {projectStatuses.map((status) => (
              <option key={status} value={status}>
                {statusLabel[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="visibility">Who can see it</Label>
          <select
            id="visibility"
            name="visibility"
            defaultValue={initial?.visibility ?? "internal"}
            className="h-12 rounded-md border border-input bg-card px-4 text-base"
          >
            {projectVisibilities.map((visibility) => (
              <option key={visibility} value={visibility}>
                {visibilityLabel[visibility]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
