"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { ProjectTabs } from "@/components/project-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { formatWhen } from "@/lib/projects";
import type { Member } from "@/lib/features";
import {
  ticketPriorities,
  ticketPriorityLabel,
  ticketStatusLabel,
  ticketStatuses,
  ticketCode,
  ticketTypeLabel,
  type Ticket,
  type TicketPriority,
} from "@/lib/tickets";

const selectClass = "h-12 rounded-md border border-input bg-card px-4 text-base";

export default function ProjectTicketsPage() {
  const params = useParams<{ id: string }>();
  const { data } = authClient.useSession();
  const staff = canWrite(roleOf(data?.user));
  const [name, setName] = useState("Project");
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assigneeId, setAssigneeId] = useState("");

  useEffect(() => {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (priority) query.set("priority", priority);
    if (assigneeId) query.set("assigneeId", assigneeId);
    const suffix = query.size ? `?${query.toString()}` : "";
    api<{ project: { name: string }; tickets: Ticket[] }>(`/api/projects/${params.id}/tickets${suffix}`)
      .then((body) => {
        setName(body.project.name);
        setTickets(body.tickets);
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = `/login?next=/projects/${params.id}/tickets`;
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load tickets.");
        setTickets([]);
      });
  }, [params.id, status, priority, assigneeId]);

  useEffect(() => {
    if (!staff) return;
    api<{ members: Member[] }>("/api/members")
      .then((body) => setMembers(body.members))
      .catch(() => setMembers([]));
  }, [staff]);

  return (
    <div>
      <PageTitle title={`Tickets, ${name}`} />
      <ProjectTabs projectId={params.id} projectName={name} />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Tickets</h1>
          <p className="mt-2 text-muted-foreground">Questions, bugs, and requests on {name}.</p>
        </div>
        <Button asChild>
          <Link href={`/projects/${params.id}/tickets/new`}>New ticket</Link>
        </Button>
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Status
          <select className={selectClass} value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Any</option>
            {ticketStatuses.map((item) => (
              <option key={item} value={item}>
                {ticketStatusLabel[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Priority
          <select className={selectClass} value={priority} onChange={(event) => setPriority(event.target.value)}>
            <option value="">Any</option>
            {ticketPriorities.map((item) => (
              <option key={item} value={item}>
                {ticketPriorityLabel[item]}
              </option>
            ))}
          </select>
        </label>
        {staff ? (
          <label className="grid gap-1 text-xs text-muted-foreground">
            Assignee
            <select className={selectClass} value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
              <option value="">Anyone</option>
              <option value="unassigned">Unassigned</option>
              {members.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {tickets === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading tickets…</p> : null}
      {tickets && tickets.length === 0 && !error ? (
        <p className="mt-10 max-w-md text-muted-foreground">No tickets match.</p>
      ) : null}
      <ul className="mt-6 divide-y divide-border border-y border-border">
        {tickets?.map((ticket) => (
          <li key={ticket.id}>
            <Link
              href={`/projects/${params.id}/tickets/${ticket.id}`}
              className="grid gap-2 py-4 hover:bg-card sm:px-2"
            >
              <span className="font-medium">
                <span className="mr-2 text-primary">{ticketCode(ticket.number)}</span>
                {ticket.title}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone={ticket.status}>{ticketStatusLabel[ticket.status]}</Badge>
                <Badge tone={ticket.priority}>{ticketPriorityLabel[ticket.priority as TicketPriority]}</Badge>
                <span>{ticketTypeLabel[ticket.type]}</span>
                <span>{ticket.assigneeName ?? "Unassigned"}</span>
                <span>{formatWhen(ticket.updatedAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
