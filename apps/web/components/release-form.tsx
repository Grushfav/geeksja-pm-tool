"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Markdown } from "@/lib/markdown";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { featureStatusLabel, type FeatureStatus } from "@/lib/features";
import { releaseStatuses, releaseStatusLabel, type ReleaseStatus } from "@/lib/releases";
import { ticketTypeLabel, type TicketType } from "@/lib/tickets";
import { queueReleasePublish } from "@/components/release-publish-queue";
import type { Release } from "@/lib/releases";

const selectClass = "h-12 w-full rounded-md border border-input bg-card px-4 text-base";

const featureRank: Record<FeatureStatus, number> = {
  ready: 0,
  testing: 1,
  development: 2,
  planned: 3,
  backlog: 4,
  released: 5,
};

export type ReleaseFormValues = {
  version: string;
  name: string;
  releaseDate: string;
  status: ReleaseStatus;
  notes: string;
  featureIds: string[];
  ticketIds: string[];
};

type CatalogFeature = { id: string; title: string; status: FeatureStatus };
type CatalogTicket = { id: string; title: string; type: TicketType };

export function ReleaseForm({
  projectId,
  initial,
  features,
  tickets,
  submitLabel,
  shared = null,
  onSubmit,
}: {
  projectId: string;
  initial?: Partial<ReleaseFormValues>;
  features: CatalogFeature[];
  tickets: CatalogTicket[];
  submitLabel: string;
  shared?: boolean | null;
  onSubmit: (values: ReleaseFormValues) => Promise<Release | { release: Release } | void>;
}) {
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [featureIds, setFeatureIds] = useState<string[]>(initial?.featureIds ?? []);
  const [ticketIds, setTicketIds] = useState<string[]>(initial?.ticketIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState<ReleaseFormValues | null>(null);

  const orderedFeatures = useMemo(
    () =>
      [...features].sort((a, b) => {
        const rank = featureRank[a.status] - featureRank[b.status];
        if (rank !== 0) return rank;
        return a.title.localeCompare(b.title);
      }),
    [features],
  );

  function toggle(list: string[], id: string, setList: (next: string[]) => void) {
    setList(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
  }

  async function generate() {
    setGenerating(true);
    setError(null);
    try {
      const body = await api<{ notes: string }>(`/api/projects/${projectId}/releases/notes`, {
        method: "POST",
        body: JSON.stringify({ featureIds, ticketIds }),
      });
      setNotes(body.notes);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not draft the notes.");
    } finally {
      setGenerating(false);
    }
  }

  function readValues(form: FormData): ReleaseFormValues {
    return {
      version: String(form.get("version") ?? ""),
      name: String(form.get("name") ?? ""),
      releaseDate: String(form.get("releaseDate") ?? ""),
      status: String(form.get("status") ?? "draft") as ReleaseStatus,
      notes,
      featureIds,
      ticketIds,
    };
  }

  async function save(values: ReleaseFormValues) {
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(values.status === "released" ? { ...values, status: "scheduled" } : values);
      if (values.status === "released") {
        const release = result && "release" in result ? result.release : result;
        if (release && "id" in release) queueReleasePublish({ projectId, releaseId: release.id, label: `${release.version}${release.name ? ` ${release.name}` : ""}` });
      }
    } catch (caught) {
      setPublishing(null);
      setError(caught instanceof Error ? caught.message : "Could not save the release.");
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = readValues(new FormData(event.currentTarget));
    if (values.status === "released" && initial?.status !== "released") {
      setPublishing(values);
      return;
    }
    await save(values);
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="version">Version</Label>
          <Input
            id="version"
            name="version"
            required
            minLength={1}
            maxLength={40}
            placeholder="1.4.0"
            defaultValue={initial?.version}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" maxLength={120} placeholder="Spring drop" defaultValue={initial?.name} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="releaseDate">Release date</Label>
          <Input id="releaseDate" name="releaseDate" type="date" defaultValue={initial?.releaseDate} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="status">Status</Label>
          <select id="status" name="status" defaultValue={initial?.status ?? "draft"} className={selectClass}>
            {releaseStatuses.map((status) => (
              <option key={status} value={status}>
                {releaseStatusLabel[status]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Features</legend>
        <p className="text-sm text-muted-foreground">Ready work is listed first. Any status can ship in this release.</p>
        {orderedFeatures.length === 0 ? <p className="text-sm text-muted-foreground">No features yet.</p> : null}
        <ul className="max-h-64 overflow-auto rounded-md border border-border">
          {orderedFeatures.map((feature) => (
            <li key={feature.id} className="border-b border-border last:border-b-0">
              <label className="flex items-center gap-3 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={featureIds.includes(feature.id)}
                  onChange={() => toggle(featureIds, feature.id, setFeatureIds)}
                />
                <span className="min-w-0 flex-1">{feature.title}</span>
                <span className={feature.status === "ready" ? "text-primary" : "text-muted-foreground"}>
                  {featureStatusLabel[feature.status]}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Tickets fixed here</legend>
        <p className="text-sm text-muted-foreground">Optional. Bugs become fixes. Requests and questions become improvements.</p>
        {tickets.length === 0 ? <p className="text-sm text-muted-foreground">No tickets yet.</p> : null}
        <ul className="max-h-64 overflow-auto rounded-md border border-border">
          {tickets.map((ticket) => (
            <li key={ticket.id} className="border-b border-border last:border-b-0">
              <label className="flex items-center gap-3 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={ticketIds.includes(ticket.id)}
                  onChange={() => toggle(ticketIds, ticket.id, setTicketIds)}
                />
                <span className="min-w-0 flex-1">{ticket.title}</span>
                <span className="text-muted-foreground">{ticketTypeLabel[ticket.type]}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="notes">Notes</Label>
          {notes.trim() ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={generating}>
                  {generating ? "Drafting…" : "Generate notes"}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>Replace the notes?</AlertDialogTitle>
                <AlertDialogDescription>Replace the notes with a new draft?</AlertDialogDescription>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void generate()}>Replace notes</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => void generate()} disabled={generating}>
              {generating ? "Drafting…" : "Generate notes"}
            </Button>
          )}
        </div>
        <Textarea
          id="notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={40000}
          placeholder="What shipped?"
          className="min-h-40 font-mono"
        />
      </div>

      {notes.trim() ? (
        <div className="rounded-lg border border-border bg-card px-4 py-4">
          <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">Preview</p>
          <div className="mt-3">
            <Markdown source={notes} />
          </div>
        </div>
      ) : null}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
      <PublishDialog
        open={publishing !== null}
        version={publishing?.version ?? initial?.version ?? ""}
        name={publishing?.name ?? initial?.name ?? ""}
        featureCount={publishing?.featureIds.length ?? featureIds.length}
        projectId={projectId}
        shared={shared}
        pending={pending}
        onOpenChange={(open) => {
          if (!open && !pending) setPublishing(null);
        }}
        onPublish={() => {
          if (publishing) void save(publishing);
        }}
      />
    </form>
  );
}

export function PublishDialog({
  open,
  version,
  name,
        featureCount,
  projectId,
  shared,
  pending,
  onOpenChange,
  onPublish,
}: {
  open: boolean;
  version: string;
  name: string;
  featureCount: number;
  projectId: string;
  shared: boolean | null;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onPublish: () => void;
}) {
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    api<{ count: number }>(`/api/projects/${projectId}/notification-audience`)
      .then((body) => {
        if (!stopped) setRecipientCount(body.count);
      })
      .catch(() => {
        if (!stopped) setRecipientCount(null);
      });
    return () => {
      stopped = true;
    };
  }, [open, projectId]);
  const label = name.trim() ? `${version} ${name.trim()}` : version || "this release";
  const featureLine =
    featureCount === 1 ? "1 feature will be marked Released." : `${featureCount} features will be marked Released.`;
  const people =
    recipientCount === null
      ? "The people who follow this project will be notified."
      : recipientCount === 1
        ? "1 person will be notified."
        : `${recipientCount} people will be notified.`;
  const who =
    shared === false
      ? `${people} Clients will not, because this project is members only.`
      : people;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Publish {label}?</AlertDialogTitle>
        <AlertDialogDescription>
          {featureLine} {who} Publication waits 60 seconds before notifications go out. You can undo during that window.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Keep editing</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "primary", size: "44" })}
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              onPublish();
            }}
          >
            {pending ? "Scheduling…" : `Schedule ${version || "release"}`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
