"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

export type InviteProject = { id: string; name: string; ownerName?: string };

export function InviteDialog({
  open,
  projects,
  initialProjectId,
  onClose,
  onSent,
}: {
  open: boolean;
  projects: InviteProject[];
  initialProjectId?: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [role, setRole] = useState<"client" | "member">("client");
  const [selected, setSelected] = useState<string[]>(initialProjectId ? [initialProjectId] : []);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setRole("client");
      setSelected(initialProjectId ? [initialProjectId] : []);
      setError(null);
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, initialProjectId]);

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/invites", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          role,
          projectIds: selected,
          note: String(form.get("note") ?? ""),
        }),
      });
      onSent();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the invite.");
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-0 w-full max-w-none border-0 bg-transparent p-0 text-foreground backdrop:bg-foreground/50 open:fixed open:inset-x-0 open:bottom-0 open:top-auto open:max-h-[92vh] lg:open:inset-auto lg:open:top-1/2 lg:open:left-1/2 lg:open:w-[520px] lg:open:-translate-x-1/2 lg:open:-translate-y-1/2"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form onSubmit={onSubmit} className="max-h-[92vh] overflow-y-auto rounded-t-[28px] bg-card p-6 shadow-pop lg:rounded-[28px] lg:p-8">
        <div className="flex items-start">
          <div>
            <h2 id={titleId} className="font-display text-[28px] leading-tight font-bold">
              Invite people
            </h2>
            <p className="mt-1 text-[15px] text-muted-foreground">They get an email with a link that works once and expires in 7 days.</p>
          </div>
          <button
            type="button"
            className="ml-auto grid size-11 place-items-center rounded-full hover:bg-muted"
            aria-label="Close"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="mt-6 space-y-5">
          <div>
            <Label htmlFor="invite-email">Email address</Label>
            <Input id="invite-email" name="email" type="email" autoComplete="email" required autoFocus className="mt-1.5 rounded-2xl" />
          </div>
          <fieldset>
            <legend className="text-[14px] font-semibold">Role</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <RoleCard
                name="role"
                value="client"
                checked={role === "client"}
                title="Client"
                description="Sees only the projects you share. Can comment and open tickets."
                onChange={() => setRole("client")}
              />
              <RoleCard
                name="role"
                value="member"
                checked={role === "member"}
                title="Member"
                description="GeeksJA staff. Can edit features, boards and releases."
                onChange={() => setRole("member")}
              />
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-[14px] font-semibold">Share these projects</legend>
            <div className="mt-2 space-y-1">
              {projects.length === 0 ? <p className="text-sm text-muted-foreground">No projects yet. You can still send the invite.</p> : null}
              {projects.map((project) => (
                <label key={project.id} className="flex h-12 cursor-pointer items-center gap-3 rounded-2xl px-3 hover:bg-muted">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={selected.includes(project.id)}
                    onChange={() => toggle(project.id)}
                  />
                  <span className="text-[15px] font-medium">{project.name}</span>
                  {project.ownerName ? <span className="ml-auto text-[13px] text-ink-3">{project.ownerName}</span> : null}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <Label htmlFor="invite-note">
              Personal note <span className="font-normal text-ink-3">(optional)</span>
            </Label>
            <Textarea id="invite-note" name="note" rows={2} className="mt-1.5 min-h-20 rounded-2xl" />
          </div>
        </div>
        {error ? (
          <p className="mt-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="quiet" size="44" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="44" disabled={pending}>
            {pending ? "Sending…" : "Send invite"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

function RoleCard({
  name,
  value,
  checked,
  title,
  description,
  onChange,
}: {
  name: string;
  value: string;
  checked: boolean;
  title: string;
  description: string;
  onChange: () => void;
}) {
  return (
    <label
      className={`cursor-pointer rounded-2xl border-2 p-4 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${checked ? "border-foreground bg-muted" : "border-border"}`}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="sr-only" />
      <span className="flex items-center gap-2 text-[15px] font-bold">
        <span
          className={`grid size-5 place-items-center rounded-full ${checked ? "bg-foreground text-background" : "border-2 border-input"}`}
          aria-hidden="true"
        >
          {checked ? (
            <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : null}
        </span>
        {title}
      </span>
      <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">{description}</span>
    </label>
  );
}
