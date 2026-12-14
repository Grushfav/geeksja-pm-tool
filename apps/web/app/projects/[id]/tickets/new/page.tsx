"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ProjectTabs } from "@/components/project-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import {
  ticketPriorities,
  ticketPriorityLabel,
  ticketTypeLabel,
  ticketTypes,
  type Ticket,
  type TicketPriority,
  type TicketType,
} from "@/lib/tickets";

const selectClass = "h-12 w-full rounded-md border border-input bg-card px-4 text-base";

export default function NewTicketPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    setPending(true);
    setError(null);
    try {
      const created = await api<{ ticket: Ticket }>(`/api/projects/${params.id}/tickets`, {
        method: "POST",
        body: JSON.stringify({
          title: String(data.get("title") ?? ""),
          body: String(data.get("body") ?? ""),
          type: String(data.get("type") ?? "question") as TicketType,
          priority: String(data.get("priority") ?? "medium") as TicketPriority,
        }),
      });
      if (file instanceof File && file.size > 0) {
        const upload = new FormData();
        upload.set("file", file);
        await api(`/api/projects/${params.id}/tickets/${created.ticket.id}/attachments`, {
          method: "POST",
          body: upload,
        });
      }
      router.push(`/projects/${params.id}/tickets/${created.ticket.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the ticket.");
      setPending(false);
    }
  }

  return (
    <div>
      <ProjectTabs projectId={params.id} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">New ticket</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        Tell us what happened, or what you would like built. A file is optional.
      </p>
      <form onSubmit={onSubmit} className="mt-8 grid max-w-xl gap-5">
        <div className="grid gap-2">
          <Label htmlFor="title">Title</Label>
          <Input id="title" name="title" required minLength={2} maxLength={160} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="body">Description</Label>
          <Textarea id="body" name="body" required />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="type">Type</Label>
            <select id="type" name="type" defaultValue="bug" className={selectClass}>
              {ticketTypes.map((type) => (
                <option key={type} value={type}>
                  {ticketTypeLabel[type]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="priority">Priority</Label>
            <select id="priority" name="priority" defaultValue="medium" className={selectClass}>
              {ticketPriorities.map((priority) => (
                <option key={priority} value={priority}>
                  {ticketPriorityLabel[priority]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="file">Attachment</Label>
          <input id="file" name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain" />
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Opening…" : "Open ticket"}
          </Button>
        </div>
      </form>
    </div>
  );
}
