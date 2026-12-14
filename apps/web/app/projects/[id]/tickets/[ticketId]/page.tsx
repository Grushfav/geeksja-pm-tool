"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { ProjectTabs } from "@/components/project-tabs";
import { FeatureChip, TicketThread } from "@/components/ticket-thread";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Member } from "@/lib/features";
import { formatSize, formatWhen } from "@/lib/projects";
import { nextTicketStatus } from "@/lib/shortcuts";
import {
  clientMoves,
  staffMoves,
  ticketCode,
  ticketPriorityLabel,
  ticketStatuses,
  ticketStatusLabel,
  ticketTypeLabel,
  type Ticket,
  type TicketEvent,
  type TicketFile,
  type TicketMessage,
  type TicketStatus,
} from "@/lib/tickets";

export default function TicketPage() {
  const params = useParams<{ id: string; ticketId: string }>();
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const staff = canWrite(role);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [files, setFiles] = useState<TicketFile[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const body = await api<{ ticket: Ticket; messages: TicketMessage[]; events?: TicketEvent[]; attachments: TicketFile[] }>(
      `/api/projects/${params.id}/tickets/${params.ticketId}`,
    );
    setTicket(body.ticket);
    setMessages(body.messages);
    setEvents(body.events ?? []);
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

  useEffect(() => {
    function onTicket(event: Event) {
      if (!staff || !ticket) return;
      const detail = (event as CustomEvent<string>).detail;
      const userId = data?.user && "id" in data.user ? String(data.user.id) : "";
      if (detail === "assign" && userId) void assign(userId);
      if (detail === "status") {
        const next = nextTicketStatus(ticket.status);
        if (next) void changeStatus(next);
      }
    }
    window.addEventListener("geeksja-ticket", onTicket);
    return () => window.removeEventListener("geeksja-ticket", onTicket);
  });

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

  async function sendMessage(body: string, internal: boolean) {
    if (internal && !staff) throw new Error("Team notes are for the team.");
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}/messages`, {
        method: "POST",
        body: JSON.stringify({ body, ...(internal ? { internal: true } : {}) }),
      });
      await load();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not send that.";
      setError(message);
      throw new Error(message);
    } finally {
      setPending(false);
    }
  }

  async function upload(file: File) {
    const data = new FormData();
    data.set("file", file);
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${params.id}/tickets/${params.ticketId}/attachments`, { method: "POST", body: data });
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

  if (error && !ticket) return <p className="text-destructive" role="alert">{error}</p>;
  if (!ticket) return <p className="text-sm text-muted-foreground" role="status">Loading ticket…</p>;

  const moves = staff ? staffMoves(ticket.status) : clientMoves(ticket.status);

  return (
    <article className="pb-[calc(18rem+env(safe-area-inset-bottom))] lg:pb-56">
      <PageTitle title={`${ticket.title}, ${ticket.projectName}`} />
      <ProjectTabs projectId={params.id} projectName={ticket.projectName} />
      <p className="mt-4">
        <Link href={`/projects/${params.id}/tickets`} className="text-[14px] font-semibold text-primary">
          Tickets
        </Link>
      </p>
      <p className="mt-3 text-[14px] font-bold text-primary">{ticketCode(ticket.number)}</p>
      <h1 className="mt-1 font-display text-[34px] leading-none font-extrabold tracking-tight break-words lg:text-5xl">{ticket.title}</h1>
      <TicketProgress status={ticket.status} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge tone={ticket.status}>{ticketStatusLabel[ticket.status]}</Badge>
        <Badge tone={ticket.priority}>{ticketPriorityLabel[ticket.priority]}</Badge>
        <span>{ticketTypeLabel[ticket.type]}</span>
        <span>Opened by {ticket.authorName}</span>
        <span>{formatWhen(ticket.createdAt)}</span>
      </div>
      <details className="mt-4 rounded-[24px] bg-card p-4 lg:hidden">
        <summary className="cursor-pointer text-[15px] font-bold">Details</summary>
        <TicketControls
          idPrefix="phone"
          staff={staff}
          ticket={ticket}
          members={members}
          moves={moves}
          projectId={params.id}
          onAssign={assign}
          onStatus={changeStatus}
          onConvert={convert}
        />
      </details>
      <div className="mt-4 hidden lg:block">
        <TicketControls
          idPrefix="desk"
          staff={staff}
          ticket={ticket}
          members={members}
          moves={moves}
          projectId={params.id}
          onAssign={assign}
          onStatus={changeStatus}
          onConvert={convert}
        />
      </div>
      {files.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Files">
          {files.map((file) => (
            <li key={file.id}>
              <a
                className="inline-flex h-11 max-w-xs items-center truncate rounded-full bg-card px-4 text-[14px] font-medium"
                href={`/api/attachments/${file.id}`}
              >
                {file.filename}
                <span className="sr-only">, {formatSize(file.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <TicketThread
        replyName={staff ? clientReplyName(ticket, messages, members) : null}
        ticket={ticket}
        messages={messages}
        events={events}
        staff={staff}
        pending={pending}
        error={error}
        onSend={sendMessage}
        onUpload={upload}
      />
    </article>
  );
}

function TicketProgress({ status }: { status: TicketStatus }) {
  const index = ticketStatuses.indexOf(status);
  return (
    <ol className="mt-4 flex gap-1" aria-label="Ticket progress">
      {ticketStatuses.map((item, step) => (
        <li key={item} className="min-w-0 flex-1">
          <span
            className={`block h-2 rounded-full ${step < index ? "bg-primary" : step === index ? "bg-mango" : "bg-muted"}`}
          >
            <span className="sr-only">
              {ticketStatusLabel[item]}
              {step === index ? ", current" : step < index ? ", done" : ""}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function TicketControls({
  idPrefix,
  staff,
  ticket,
  members,
  moves,
  projectId,
  onAssign,
  onStatus,
  onConvert,
}: {
  idPrefix: string;
  staff: boolean;
  ticket: Ticket;
  members: Member[];
  moves: TicketStatus[];
  projectId: string;
  onAssign: (id: string) => void;
  onStatus: (status: TicketStatus) => void;
  onConvert: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2">
      {staff ? (
        <label htmlFor={`${idPrefix}-assignee`} className="grid w-full gap-1 text-[13px] font-medium text-muted-foreground sm:w-auto">
          Assignee
          <select
            id={`${idPrefix}-assignee`}
            className="h-12 w-full rounded-2xl border border-input bg-card px-4 text-base sm:w-56"
            value={ticket.assigneeId ?? ""}
            onChange={(event) => onAssign(event.target.value)}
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
      <div className="flex flex-wrap gap-2" role="group" aria-label="Change status">
        {moves.map((status) => (
          <Button key={status} type="button" variant="outline" size="44" onClick={() => onStatus(status)}>
            {status === "closed"
              ? "Close"
              : status === "open" && (ticket.status === "resolved" || ticket.status === "closed")
                ? "Reopen"
                : ticketStatusLabel[status]}
          </Button>
        ))}
      </div>
      {staff && ticket.type === "feature_request" && !ticket.featureId ? (
        <Button type="button" size="44" onClick={onConvert}>
          Turn into a feature
        </Button>
      ) : null}
      {ticket.featureId ? (
        <Link href={`/projects/${projectId}/features/${ticket.featureId}`} className="inline-flex items-center">
          <FeatureChip number={ticket.featureNumber} title={ticket.featureTitle ?? "Linked feature"} />
        </Link>
      ) : null}
    </div>
  );
}

function clientReplyName(ticket: Ticket, messages: TicketMessage[], members: Member[]) {
  if (members.length === 0) return null;
  const staffIds = new Set(members.map((member) => member.id));
  if (!staffIds.has(ticket.authorId)) return ticket.authorName;
  return messages.find((message) => message.internal !== true && !staffIds.has(message.authorId))?.authorName ?? null;
}
