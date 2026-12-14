"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatWhen } from "@/lib/projects";
import { featureCode, type Ticket, type TicketEvent, type TicketMessage } from "@/lib/tickets";
import { cn } from "@/lib/utils";

const accept = "image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain";

export function TicketThread({
  ticket,
  messages,
  events = [],
  staff,
  replyName = null,
  pending,
  error,
  onSend,
  onUpload,
}: {
  ticket: Ticket;
  messages: TicketMessage[];
  events?: TicketEvent[];
  staff: boolean;
  replyName?: string | null;
  pending: boolean;
  error: string | null;
  onSend: (body: string, internal: boolean) => Promise<void>;
  onUpload: (file: File) => Promise<void>;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef(false);
  const shown = staff ? messages : messages.filter((message) => message.internal !== true);

  useEffect(() => {
    document.documentElement.classList.add("ticket-dock");
    return () => document.documentElement.classList.remove("ticket-dock");
  }, []);

  useEffect(() => {
    if (!pendingScroll.current) return;
    pendingScroll.current = false;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  return (
    <>
      <ol aria-label="Conversation" className="mt-8 grid gap-3">
        <li className="rounded-[20px] bg-card px-4 py-3">
          <p className="text-[13px] text-ink-3">
            {ticket.authorName} opened this · {formatWhen(ticket.createdAt)}
          </p>
          <p className="mt-2 text-[16px] leading-relaxed break-words whitespace-pre-wrap">{ticket.body}</p>
        </li>
        {shown.length === 0 && events.length === 0 ? <li className="text-[15px] text-muted-foreground">No replies yet.</li> : null}
        {threadItems(shown, events).map((item) => {
          if (item.kind === "event") {
            return (
              <li key={item.id} className="px-4 py-1 text-center text-[13px] text-ink-3">
                {item.body} · {formatWhen(item.createdAt)}
              </li>
            );
          }
          const message = item.message;
          const note = message.internal === true;
          const reply = !note && message.authorId !== ticket.authorId;
          return (
            <li
              key={message.id}
              className={cn(
                "rounded-[20px] px-4 py-3",
                note ? "bg-mango text-on-fill" : "bg-card",
                reply && "ml-4 border-l-4 border-primary sm:ml-10",
              )}
            >
              {note ? <p className="text-[13px] font-bold">Team only</p> : null}
              <p className={cn("text-[13px]", note ? "mt-1" : "text-ink-3")}>
                {message.authorName} · {formatWhen(message.createdAt)}
              </p>
              <p className="mt-2 text-[16px] leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
            </li>
          );
        })}
      </ol>
      <div ref={endRef} />
      <TicketComposer
        staff={staff}
        authorName={ticket.authorName}
        replyName={replyName}
        closed={ticket.status === "closed"}
        pending={pending}
        error={error}
        onUpload={onUpload}
        onSend={async (body, internal) => {
          pendingScroll.current = true;
          try {
            await onSend(body, internal);
          } catch {
            pendingScroll.current = false;
            throw new Error("send failed");
          }
        }}
      />
    </>
  );
}

function TicketComposer({
  staff,
  authorName,
  replyName,
  closed,
  pending,
  error,
  onSend,
  onUpload,
}: {
  staff: boolean;
  authorName: string;
  replyName: string | null;
  closed: boolean;
  pending: boolean;
  error: string | null;
  onSend: (body: string, internal: boolean) => Promise<void>;
  onUpload: (file: File) => Promise<void>;
}) {
  const hintId = useId();
  const fieldId = useId();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [body, setBody] = useState("");
  const note = staff && mode === "note";
  const replyTo = staff ? replyLabel(replyName) : "Reply";
  const visibleTo = staff
    ? replyName
      ? `${replyName} can see this reply.`
      : "The client can see this reply."
    : `${authorName} can see this reply.`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    try {
      await onSend(text, note);
      setBody("");
    } catch {
      // The ticket page shows the error in this dock.
    }
  }

  useEffect(() => {
    function onComposer(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === "reply") setMode("reply");
      if (detail === "note" && staff) setMode("note");
      if (detail === "toggle" && staff) setMode((current) => (current === "reply" ? "note" : "reply"));
      if (detail === "reply" || detail === "note" || detail === "toggle") {
        window.setTimeout(() => document.getElementById(fieldId)?.focus(), 0);
      }
    }
    window.addEventListener("geeksja-composer", onComposer);
    return () => window.removeEventListener("geeksja-composer", onComposer);
  }, [fieldId, staff]);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
    if (staff && (event.metaKey || event.ctrlKey) && event.key === "/") {
      event.preventDefault();
      setMode((current) => (current === "reply" ? "note" : "reply"));
    }
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 z-20 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-4">
      <div className="pointer-events-none mx-auto w-full max-w-[1360px] bg-gradient-to-t from-background from-60% to-transparent px-3 pt-6 lg:px-8">
        <div className="pointer-events-auto">
          {error ? (
            <p className="mb-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {closed ? (
            <p className="rounded-[24px] bg-card px-4 py-4 text-[15px] shadow-pop">This ticket is closed. Reopen it to write again.</p>
          ) : (
            <form
              onSubmit={submit}
              aria-label={note ? "Team note" : "Reply"}
              className={cn("rounded-[26px] p-2 shadow-pop", note ? "bg-mango text-on-fill" : "bg-[#14142B] text-white dark:bg-card dark:text-card-foreground")}
            >
              {staff ? (
                <div className="flex flex-wrap gap-1 p-1">
                  <button
                    type="button"
                    aria-pressed={mode === "reply"}
                    className={cn(
                      "h-11 rounded-full px-4 text-[14px] font-bold",
                      mode === "reply" ? "bg-primary text-primary-foreground" : "text-current",
                    )}
                    onClick={() => setMode("reply")}
                  >
                    {replyTo}
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "note"}
                    className={cn(
                      "h-11 rounded-full px-4 text-[14px] font-bold",
                      mode === "note" ? "bg-[#14142B] text-white" : "text-current",
                    )}
                    onClick={() => setMode("note")}
                  >
                    Team note
                  </button>
                </div>
              ) : (
                <p className="px-4 pt-2 text-[14px] font-bold">Reply</p>
              )}
              <p id={hintId} className={cn("px-4 pb-1 text-[13px]", note && "font-bold")}>
                {note ? "Team only. Clients never see this." : visibleTo}
              </p>
              {staff ? <p className="sr-only">Command Enter sends. Command slash switches between reply and team note.</p> : null}
              <div className="flex items-end rounded-[20px] bg-card p-1 text-foreground">
                <label className="sr-only" htmlFor={fieldId}>
                  {note ? "Team note" : replyTo}
                </label>
                <Textarea
                  id={fieldId}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  onKeyDown={onKeyDown}
                  aria-describedby={hintId}
                  maxLength={8000}
                  rows={3}
                  placeholder={note ? "Write a note for the team." : "Write a reply."}
                  className="max-h-32 min-h-16 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-3 py-3 shadow-none"
                />
                <label className="relative mb-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--ring)]">
                  <span className="sr-only">Attach a file</span>
                  <input
                    className="sr-only"
                    type="file"
                    accept={accept}
                    disabled={pending}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void onUpload(file);
                    }}
                  />
                  <ClipIcon />
                </label>
                <Button type="submit" className="m-1" disabled={pending || body.trim().length === 0} variant={note ? "ink" : "primary"}>
                  {pending ? "Sending…" : "Send"}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function threadItems(messages: TicketMessage[], events: TicketEvent[]) {
  const rows: ({ kind: "message"; id: string; createdAt: string; message: TicketMessage } | ({ kind: "event" } & TicketEvent))[] = [
    ...messages.map((message) => ({ kind: "message" as const, id: message.id, createdAt: message.createdAt, message })),
    ...events.map((event) => ({ kind: "event" as const, ...event })),
  ];
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function FeatureChip({ number, title }: { number: number | null; title: string }) {
  return (
    <span className="inline-flex h-8 items-center gap-2 rounded-full bg-muted px-3 text-[13px] font-bold">
      {number ? <span className="text-primary">{featureCode(number)}</span> : null}
      <span className="max-w-[16rem] truncate font-semibold">{title}</span>
    </span>
  );
}

function replyLabel(name: string | null) {
  const first = name?.trim().split(/\s+/)[0] ?? "";
  if (!first || first.length > 16) return "Reply";
  return `Reply to ${first}`;
}

function ClipIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}
