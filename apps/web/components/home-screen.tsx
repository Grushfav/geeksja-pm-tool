"use client";

import { useEffect, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { api } from "@/lib/api";
import { authClient, roleOf } from "@/lib/auth-client";
import type { Project } from "@/lib/projects";

const fallbackContact = { name: "Gavin", email: "gavin@geeksja.com", title: "Account lead" };

export function HomeScreen({ children }: { children: ReactNode }) {
  const { data } = authClient.useSession();
  const role = roleOf(data?.user);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [contact, setContact] = useState(fallbackContact);

  useEffect(() => {
    if (role !== "client") return;
    api<{ projects: Project[] }>("/api/projects")
      .then((body) => setProjects(body.projects))
      .catch(() => setProjects([]));
    api<{ contact: { name: string; email: string; title: string } }>("/api/account/contact")
      .then((body) => setContact(body.contact))
      .catch(() => setContact(fallbackContact));
  }, [role]);

  if (role === "client" && projects === null) {
    return <p className="text-sm text-muted-foreground">Checking your session…</p>;
  }

  if (role === "client" && projects?.length === 0) {
    const name = data?.user.name?.split(" ")[0] || "there";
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

  return children;
}
