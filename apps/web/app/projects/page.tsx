"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { InviteDialog, type InviteProject } from "@/components/invite-dialog";
import { PageTitle } from "@/components/page-title";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import { formatWhen, statusLabel, visibilityLabel, type Project } from "@/lib/projects";

type PendingInvite = {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  expired: boolean;
  projects: Array<{ id: string; name: string }>;
};

export default function ProjectsPage() {
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteTick, setInviteTick] = useState(0);

  function load() {
    api<{ projects: Project[] }>("/api/projects")
      .then((body) => setProjects(body.projects))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/projects";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load projects.");
        setProjects([]);
      });
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (role !== "admin") return;
    api<{ invites: PendingInvite[] }>("/api/invites")
      .then((body) => setInvites(body.invites))
      .catch(() => setInvites([]));
  }, [role, inviteTick]);

  return (
    <div>
      <PageTitle title="Projects" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Projects</h1>
          <p className="mt-2 text-muted-foreground">
            {role === "client" ? "Work that has been shared with you." : "Everything the team is tracking."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {role === "admin" ? (
            <Button type="button" onClick={() => setInviteOpen(true)}>
              Invite people
            </Button>
          ) : null}
          {canWrite(role) ? (
            <Button asChild>
              <Link href="/projects/new">New project</Link>
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {projects === null ? <p className="mt-8 text-sm text-muted-foreground">Loading projects…</p> : null}
      {projects?.length === 0 && !error ? (
        <p className="mt-10 max-w-md text-muted-foreground">
          {role === "client" ? "No projects shared with you yet." : "No projects yet. When a member adds one, it will show up here."}
        </p>
      ) : null}
      <ul className="mt-8 divide-y divide-border border-y border-border">
        {projects?.map((project) => (
          <li key={project.id}>
            <Link href={`/projects/${project.id}`} className="grid gap-2 py-4 hover:bg-card sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-2">
              <div>
                <p className="font-medium">{project.name}</p>
                <p className="text-sm text-muted-foreground">{project.summary || "No summary yet."}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone={project.status}>{statusLabel[project.status]}</Badge>
                <Badge tone={project.visibility}>{visibilityLabel[project.visibility]}</Badge>
                <span>Updated {formatWhen(project.updatedAt)}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {role === "admin" ? (
        <section className="mt-12" aria-labelledby="pending-heading">
          <h2 id="pending-heading" className="font-display text-[22px] font-bold">
            Pending invites
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Invites waiting to be accepted. People live here for now, on the projects page, until a separate People page exists.
          </p>
          {invites.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No invites are waiting.</p> : null}
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="block font-medium">{invite.email}</span>
                  <span className="text-sm text-muted-foreground">
                    {invite.role === "member" ? "Member" : "Client"}
                    {invite.expired ? " · expired" : ` · expires ${new Date(invite.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                    {invite.projects.length ? ` · ${invite.projects.map((project) => project.name).join(", ")}` : ""}
                  </span>
                </span>
                <span className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void api(`/api/invites/${invite.id}/resend`, { method: "POST" }).then(() => setInviteTick((value) => value + 1));
                    }}
                  >
                    Resend
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    onClick={() => {
                      void api(`/api/invites/${invite.id}/revoke`, { method: "POST" }).then(() =>
                        setInvites((current) => current.filter((item) => item.id !== invite.id)),
                      );
                    }}
                  >
                    Revoke
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {role === "admin" ? (
        <InviteDialog
          open={inviteOpen}
          projects={(projects ?? []).map((project): InviteProject => ({ id: project.id, name: project.name, ownerName: project.ownerName }))}
          initialProjectId={projects?.length === 1 ? projects[0]?.id : undefined}
          onClose={() => setInviteOpen(false)}
          onSent={() => {
            load();
            setInviteTick((value) => value + 1);
          }}
        />
      ) : null}
    </div>
  );
}
