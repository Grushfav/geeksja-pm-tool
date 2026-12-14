"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { MarketingHero } from "@/components/marketing-hero";
import { api } from "@/lib/api";
import { authClient, roleOf } from "@/lib/auth-client";
import { notificationHref, type HubNotification } from "@/lib/notifications";
import { statusLabel, type Project } from "@/lib/projects";
import { Badge } from "@/components/ui/badge";

const fallbackContact = { name: "Gavin", email: "gavin@geeksja.com", title: "Account lead" };

export function HomeScreen() {
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [needs, setNeeds] = useState<HubNotification[] | null>(null);
  const [contact, setContact] = useState(fallbackContact);

  useEffect(() => {
    if (!data?.user) return;
    api<{ projects: Project[] }>("/api/projects")
      .then((body) => setProjects(body.projects))
      .catch(() => setProjects([]));
    api<{ notifications: HubNotification[] }>("/api/notifications?unread=1&limit=5")
      .then((body) => setNeeds(body.notifications))
      .catch(() => setNeeds([]));
  }, [data?.user]);

  useEffect(() => {
    if (role !== "client" || !projects || projects.length > 0) return;
    api<{ contact: { name: string; email: string; title: string } }>("/api/account/contact")
      .then((body) => setContact(body.contact))
      .catch(() => setContact(fallbackContact));
  }, [role, projects]);

  if (isPending) return <p className="text-sm text-muted-foreground">Checking your session…</p>;
  if (!data?.user) return <MarketingHero />;
  if (projects === null || needs === null) return <p className="text-sm text-muted-foreground">Loading home…</p>;

  if (role === "client" && projects.length === 0) {
    const name = data.user.name?.split(" ")[0] || "there";
    return (
      <div>
        <h1 className="font-display text-[40px] leading-[0.98] font-extrabold lg:text-[64px]">Hi {name}</h1>
        <div className="mt-6">
          <EmptyState
            heading="No projects shared with you yet"
            body={`When GeeksJA shares a project with you, it shows up here with its stage, updates and releases. We've let ${contact.name.split(" ")[0] || "your contact"} know you've joined.`}
            actionHref={`mailto:${contact.email}`}
            actionLabel={`Message ${contact.name.split(" ")[0] || "GeeksJA"}`}
            contact={contact}
          />
        </div>
        <section className="mt-4 rounded-[24px] bg-card p-5 lg:p-6" aria-labelledby="next-heading">
          <h2 id="next-heading" className="font-display text-[22px] font-bold">
            What happens next
          </h2>
          <ol className="mt-4 grid gap-4 lg:grid-cols-3">
            {[
              ["GeeksJA shares your project", "Usually the same day you join."],
              ["You get a notification", "By email, and in the hub."],
              ["You see the full picture", "Stage, team updates, tickets and releases."],
            ].map(([title, body], index) => (
              <li key={title} className="flex gap-3">
                <span className="font-display grid size-9 shrink-0 place-items-center rounded-full bg-foreground font-bold text-background">
                  {index + 1}
                </span>
                <span>
                  <span className="block text-[16px] font-bold">{title}</span>
                  <span className="text-[15px] text-muted-foreground">{body}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    );
  }

  const waiting = needs.length > 0;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
      <section
        aria-labelledby="needs-heading"
        className={waiting ? "rounded-[24px] bg-mango p-5 text-on-fill lg:p-6" : "rounded-[24px] bg-card p-5 lg:p-6"}
      >
        <h1 id="needs-heading" className="font-display text-[28px] font-bold">
          Needs you
        </h1>
        {waiting ? null : <p className="mt-2 text-[15px] text-muted-foreground">Nothing needs you right now.</p>}
        <ul className="mt-4 grid gap-2">
          {needs.map((item) => (
            <li key={item.id}>
              <Link
                href={notificationHref(item.link)}
                className="flex min-h-14 items-center rounded-2xl bg-white/80 px-3.5 py-3 text-on-fill hover:bg-white"
              >
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{item.title}</span>
                  {item.body ? <span className="block truncate text-[13px]">{item.body}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/notifications" className={waiting ? "mt-4 inline-flex h-11 items-center text-[15px] font-semibold" : "mt-4 inline-flex h-11 items-center text-[15px] font-semibold text-primary"}>
          Inbox
        </Link>
      </section>
      <section aria-labelledby="projects-heading">
        <div className="flex items-end justify-between gap-3">
          <h2 id="projects-heading" className="font-display text-[28px] font-bold">
            Projects
          </h2>
          <Link href="/projects" className="text-[15px] font-semibold text-primary">
            All projects
          </Link>
        </div>
        {projects.length === 0 ? <p className="mt-4 text-[15px] text-muted-foreground">No projects yet.</p> : null}
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id}>
              <Link href={`/projects/${project.id}`} className="block h-full rounded-[24px] bg-card p-5">
                <span className="font-display block text-[22px] leading-tight font-bold">{project.name}</span>
                <span className="mt-2 block text-[15px] leading-relaxed text-muted-foreground">{project.summary || "No summary yet."}</span>
                <span className="mt-3 inline-flex">
                  <Badge tone={project.status}>{statusLabel[project.status]}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
