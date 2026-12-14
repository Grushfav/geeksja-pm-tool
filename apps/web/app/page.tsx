import type { Metadata } from "next";
import { HomeActions } from "@/components/home-actions";
import { HomeScreen } from "@/components/home-screen";

export const metadata: Metadata = { title: { absolute: "Home, GeeksJA Hub" } };

export default function HomePage() {
  return (
    <HomeScreen>
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)] lg:items-end">
      <div className="max-w-xl">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-primary">For members and clients</p>
        <h1 className="mt-3 font-display text-[34px] font-extrabold leading-[0.95] tracking-tight lg:text-5xl text-balance">
          See what GeeksJA is building.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          Projects, a board, tickets, a bell when something changes, and the notes for each release.
        </p>
        <div className="mt-8">
          <HomeActions />
        </div>
      </div>
      <ul className="grid gap-3 border-t border-border pt-6 text-sm leading-relaxed">
        <li>
          <span className="font-medium">Accounts.</span> Members keep the record. Clients see what is shared.
        </li>
        <li>
          <span className="font-medium">Projects.</span> A name, a status, and a short description. Nothing extra yet.
        </li>
        <li>
          <span className="font-medium">Files.</span> Notes and images stay on the project they belong to.
        </li>
        <li>
          <span className="font-medium">Roadmap.</span> Each feature moves from backlog to released, with updates along the way.
        </li>
        <li>
          <span className="font-medium">Board.</span> The same columns, in the order the team leaves them.
        </li>
        <li>
          <span className="font-medium">Tickets.</span> A bug, a question, or a request, with a thread back to the team.
        </li>
        <li>
          <span className="font-medium">Notifications.</span> A bell for status, updates, comments, tickets, and published releases.
        </li>
        <li>
          <span className="font-medium">Releases.</span> A version, the notes, and the features that shipped in it.
        </li>
      </ul>
    </div>
    </HomeScreen>
  );
}
