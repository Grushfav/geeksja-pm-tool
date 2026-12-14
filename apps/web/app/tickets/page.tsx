"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { formatWhen } from "@/lib/projects";
import {
  ticketPriorityLabel,
  ticketStatusLabel,
  ticketStatuses,
  ticketTypeLabel,
  type Ticket,
  type TicketStatus,
} from "@/lib/tickets";

const selectClass = "h-12 rounded-md border border-input bg-card px-4 text-base";

export default function TicketsHomePage() {
  const { data, isPending } = authClient.useSession();
  const staff = canWrite(roleOf(data?.user));
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (isPending) return;
    const path = staff ? `/api/tickets${status ? `?status=${status}` : ""}` : "/api/tickets/mine";
    api<{ tickets: Ticket[] }>(path)
      .then((body) => setTickets(body.tickets))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/tickets";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load tickets.");
        setTickets([]);
      });
  }, [isPending, staff, status]);

  return (
    <div>
      <PageTitle title={staff ? "Ticket queue" : "My tickets"} />
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">{staff ? "Ticket queue" : "My tickets"}</h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        {staff
          ? "Open work across every project. Internal notes stay on the ticket, not in this list."
          : "Tickets you opened on projects shared with you."}
      </p>
      {staff ? (
        <label className="mt-6 grid w-fit gap-1 text-xs text-muted-foreground">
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
      ) : null}
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {tickets === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading tickets…</p> : null}
      {tickets && tickets.length === 0 && !error ? (
        <p className="mt-10 text-muted-foreground">{staff ? "The queue is clear." : "You have not opened a ticket yet."}</p>
      ) : null}
      <ul className="mt-6 divide-y divide-border border-y border-border">
        {tickets?.map((ticket) => (
          <li key={ticket.id}>
            <Link
              href={`/projects/${ticket.projectId}/tickets/${ticket.id}`}
              className="grid gap-2 py-4 hover:bg-card sm:px-2"
            >
              <span className="font-medium">{ticket.title}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{ticket.projectName}</span>
                <Badge tone={ticket.status as TicketStatus}>{ticketStatusLabel[ticket.status]}</Badge>
                <span>{ticketTypeLabel[ticket.type]}</span>
                <span>{ticketPriorityLabel[ticket.priority]}</span>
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
