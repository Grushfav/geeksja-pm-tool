"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  featurePriorities,
  featurePriorityLabel,
  featureStatusLabel,
  featureStatuses,
  type FeaturePriority,
  type FeatureStatus,
  type Member,
} from "@/lib/features";

const selectClass = "h-12 w-full rounded-md border border-input bg-card px-4 text-base";

export type FeatureFormValues = {
  title: string;
  description: string;
  status: FeatureStatus;
  priority: FeaturePriority;
  targetDate: string;
  assigneeId: string;
};

export function FeatureForm({
  initial,
  members,
  submitLabel,
  onSubmit,
}: {
  initial?: Partial<FeatureFormValues>;
  members: Member[];
  submitLabel: string;
  onSubmit: (values: FeatureFormValues) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const assigneeMissing =
    initial?.assigneeId && !members.some((person) => person.id === initial.assigneeId) ? initial.assigneeId : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        title: String(form.get("title") ?? ""),
        description: String(form.get("description") ?? ""),
        status: String(form.get("status") ?? "backlog") as FeatureStatus,
        priority: String(form.get("priority") ?? "medium") as FeaturePriority,
        targetDate: String(form.get("targetDate") ?? ""),
        assigneeId: String(form.get("assigneeId") ?? ""),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the feature.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid max-w-xl gap-5">
      <div className="grid gap-2">
        <Label htmlFor="title">Title</Label>
        <Input id="title" name="title" required minLength={2} maxLength={160} defaultValue={initial?.title} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="description">Description</Label>
        <Textarea id="description" name="description" defaultValue={initial?.description} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="status">Status</Label>
          <select id="status" name="status" defaultValue={initial?.status ?? "backlog"} className={selectClass}>
            {featureStatuses.map((status) => (
              <option key={status} value={status}>
                {featureStatusLabel[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="priority">Priority</Label>
          <select id="priority" name="priority" defaultValue={initial?.priority ?? "medium"} className={selectClass}>
            {featurePriorities.map((priority) => (
              <option key={priority} value={priority}>
                {featurePriorityLabel[priority]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="targetDate">Target date</Label>
          <Input id="targetDate" name="targetDate" type="date" defaultValue={initial?.targetDate ?? ""} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="assigneeId">Assignee</Label>
          <select id="assigneeId" name="assigneeId" defaultValue={initial?.assigneeId ?? ""} className={selectClass}>
            <option value="">Unassigned</option>
            {assigneeMissing ? <option value={assigneeMissing}>Current assignee</option> : null}
            {members.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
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
