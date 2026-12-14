"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConfirmButton } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

type Person = { id: string; name: string; email: string };

export function ProjectAccess({ projectId, shared }: { projectId: string; shared: boolean }) {
  const [members, setMembers] = useState<Person[]>([]);
  const [clients, setClients] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const body = await api<{ members: Person[]; clients: Person[] }>(`/api/projects/${projectId}/access`);
    setMembers(body.members);
    setClients(body.clients);
  }, [projectId]);

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load access."));
  }, [load]);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const userId = String(new FormData(form).get("userId") ?? "");
    if (!userId) return;
    setError(null);
    try {
      await api(`/api/projects/${projectId}/access`, { method: "POST", body: JSON.stringify({ userId }) });
      form.reset();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add that client.");
    }
  }

  async function onRemove(userId: string) {
    setError(null);
    try {
      await api(`/api/projects/${projectId}/access/${encodeURIComponent(userId)}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove that client.");
    }
  }

  const available = clients.filter((client) => !members.some((member) => member.id === client.id));

  return (
    <section className="mt-12" aria-labelledby="access-heading">
      <h2 id="access-heading" className="font-display text-[22px] leading-tight font-bold">
        Client access
      </h2>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        {shared
          ? "Clients listed here can see this shared project."
          : "This project is internal. A client is added here, and can see it once the project is shared."}
      </p>
      {members.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No clients have access yet.</p> : null}
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {members.map((member) => (
          <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="block font-medium">{member.name}</span>
              <span className="text-sm text-muted-foreground">{member.email}</span>
            </span>
            <ConfirmButton
              label={`Remove ${member.name}`}
              title={`Remove ${member.name}?`}
              description={`${member.name} will lose access to this project.`}
              confirmLabel="Remove access"
              variant="quiet"
              onConfirm={() => void onRemove(member.id)}
            />
          </li>
        ))}
      </ul>
      <form onSubmit={onAdd} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-medium">
          Add a client
          <select name="userId" className="h-12 min-w-56 rounded-2xl border border-input bg-card px-3 text-base" defaultValue="">
            <option value="" disabled>
              Choose a client
            </option>
            {available.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name} ({client.email})
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="44">
          Add
        </Button>
      </form>
      {error ? (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
