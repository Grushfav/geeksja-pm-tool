"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient, canWrite, roleLabel, roleOf } from "@/lib/auth-client";
import { NotificationBell } from "@/components/notification-bell";
import { Button } from "@/components/ui/button";

export function SiteHeader() {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const role = roleOf(data?.user);

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="border-b border-border">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
        <Link href="/" className="group">
          <span className="block font-serif text-xl tracking-tight text-foreground">GeeksJA</span>
          <span className="block text-xs uppercase tracking-[0.18em] text-muted-foreground">Project hub</span>
        </Link>
        <nav className="flex flex-wrap items-center gap-2 text-sm">
          {data?.user ? (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/projects">Projects</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/tickets">Tickets</Link>
              </Button>
              {canWrite(role) ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/roadmap">Roadmap</Link>
                </Button>
              ) : null}
              {canWrite(role) ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/releases">Releases</Link>
                </Button>
              ) : null}
              <NotificationBell />
              <span className="hidden text-muted-foreground sm:inline">
                {data.user.name}
                {role ? ` · ${roleLabel(role)}` : ""}
              </span>
              <Button variant="outline" size="sm" onClick={signOut} type="button">
                Sign out
              </Button>
            </>
          ) : (
            !isPending && (
              <Button asChild size="sm">
                <Link href="/login">Sign in</Link>
              </Button>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
