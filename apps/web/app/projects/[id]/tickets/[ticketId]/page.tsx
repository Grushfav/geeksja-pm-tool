"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ProjectTabs } from "@/components/project-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Member } from "@/lib/features";
import { formatSize, formatWhen } from "@/lib/projects";
import {
  clientMoves,
  staffMoves,
  ticketPriorityLabel,
  ticketStatusLabel,
  ticketTypeLabel,
  type Ticket,
  type TicketFile,
  type TicketMessage,
  type TicketStatus,
} from "@/lib/tickets";

const selectClass = "h-12 rounded-md border border-input bg-card px-4 text-base";

export default function TicketPage() {
  const params = useParams<{ id: string; ticketId: string }>();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const staff = canWrite(role);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [files, setFiles] = useState<TicketFile[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const body = await api<{ ticket: Ticket; messages: TicketMessage[]; attachments: TicketFile[] }>(
      `/api/projects/${params.id}/tickets/${params.ticketId}`,
    );
    setTicket(body.ticket);
    setMessages(body.messages);
    setFiles(body.attachments);
  }, [params.id, params.ticketId]);

  useEffect(() => {
    load().catch((caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        window.location.href = `/login?next=/projects/${params.id}/tickets/${params.ticketId}`;
        return;
      }
      setError(caught instanceof Error ? caught.message : "Could not load this ticket.");
    });
  }, [load, params.id, params.ticketId]);

  useEffect(() => {
    if (!staff) return;
    api<{ members: Member[] }>("/api/members")
      .then((body) => setMembers(body.members))
      .catch(() => setMembers([]));
  }, [staff]);

  async function changeStatus(status: TicketStatus) {
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not change the status.");
    }
  }

  async function assign(assigneeId: string) {
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}`, {
        method: "PATCH",
        body: JSON.stringify({ assigneeId }),
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not assign the ticket.");
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          body: String(data.get("body") ?? ""),
          internal: data.get("internal") === "on",
        }),
      });
      form.reset();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send that.");
    } finally {
      setPending(false);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}/attachments`, { method: "POST", body: data });
      form.reset();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not upload the file.");
    } finally {
      setPending(false);
    }
  }

  async function convert() {
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}/feature`, { method: "POST" });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the feature.");
    }
  }

  if (error && !ticket) return <p className="text-destructive">{error}</p>;
  if (!ticket) return <p className="text-sm text-muted-foreground">Loading ticket…</p>;

  const moves = staff ? staffMoves(ticket.status) : clientMoves(ticket.status);

  return (
    <article>
      <ProjectTabs projectId={params.id} projectName={ticket.projectName} />
      <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">{ticket.title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge tone={ticket.status}>{ticketStatusLabel[ticket.status]}</Badge>
        <Badge tone={ticket.priority}>{ticketPriorityLabel[ticket.priority]}</Badge>
        <span>{ticketTypeLabel[ticket.type]}</span>
        <span>Opened by {ticket.authorName}</span>
        <span>{formatWhen(ticket.createdAt)}</span>
      </div>
      <p className="mt-8 max-w-2xl whitespace-pre-wrap leading-relaxed">{ticket.body}</p>

      <div className="mt-8 flex flex-wrap items-end gap-3">
        {staff ? (
          <label className="grid gap-1 text-xs text-muted-foreground">
            Assignee
            <select
              className={selectClass}
              value={ticket.assigneeId ?? ""}
              onChange={(event) => void assign(event.target.value)}
            >
              <option value="">Unassigned</option>
              {ticket.assigneeId && !members.some((person) => person.id === ticket.assigneeId) ? (
                <option value={ticket.assigneeId}>{ticket.assigneeName ?? "Current assignee"}</option>
              ) : null}
              {members.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm text-muted-foreground">{ticket.assigneeName ? `Assigned to ${ticket.assigneeName}` : "Unassigned"}</p>
        )}
        {moves.map((status) => (
          <Button key={status} type="button" variant="outline" size="sm" onClick={() => void changeStatus(status)}>
            {status === "closed"
              ? "Close"
              : status === "open" && (ticket.status === "resolved" || ticket.status === "closed")
                ? "Reopen"
                : ticketStatusLabel[status]}
          </Button>
        ))}
        {staff && ticket.type === "feature_request" && !ticket.featureId ? (
          <Button type="button" size="sm" onClick={() => void convert()}>
            Turn into a feature
          </Button>
        ) : null}
        {ticket.featureId ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${params.id}/features/${ticket.featureId}`}>
              {ticket.featureTitle ?? "Linked feature"}
            </Link>
          </Button>
        ) : null}
      </div>
      {error ? <p className="mt-4 text-sm text-destructive">{error}</p> : null}

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Files</h2>
        {files.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No files on this ticket.</p> : null}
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
        <form onSubmit={upload} className="mt-4 flex flex-wrap items-center gap-3">
          <input name="file" type="file" required accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain" />
          <Button type="submit" size="sm" disabled={pending}>
            Upload
          </Button>
        </form>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-[22px] font-bold leading-tight">Conversation</h2>
        {messages.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No messages yet.</p> : null}
        <ol className="mt-4 grid gap-4">
          {messages.map((message) => (
            <li
              key={message.id}
              className={`rounded-md border px-4 py-3 ${message.internal ? "border-mango/50 bg-mango/20" : "border-border bg-card"}`}
            >
              <p className="text-sm text-muted-foreground">
                {message.authorName} · {formatWhen(message.createdAt)}
                {message.internal ? " · Internal" : ""}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{message.body}</p>
            </li>
          ))}
        </ol>
        {ticket.status === "closed" ? (
          <p className="mt-6 text-sm text-muted-foreground">This ticket is closed. Reopen it to write again.</p>
        ) : (
          <form onSubmit={sendMessage} className="mt-6 grid max-w-xl gap-3">
            <Label htmlFor="message">Message</Label>
            <Textarea id="message" name="body" required placeholder={staff ? "Reply, or leave a note the client will not see." : "Add a reply."} />
            {staff ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="internal" />
                Internal note. Clients never see this.
              </label>
            ) : null}
            <div>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? "Sending…" : "Send"}
              </Button>
            </div>
          </form>
        )}
      </section>
    </article>
  );
}
