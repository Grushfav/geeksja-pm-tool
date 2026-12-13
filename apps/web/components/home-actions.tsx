"use client";

import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

export function HomeActions() {
  const { data, isPending } = authClient.useSession();
  if (isPending) return <p className="text-sm text-muted-foreground">Checking your session…</p>;
  if (data?.user) {
    return (
      <Button asChild size="lg">
        <Link href="/projects">Open projects</Link>
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button asChild size="lg">
        <Link href="/login">Sign in</Link>
      </Button>
      <Button asChild size="lg" variant="outline">
        <Link href="/register">Create an account</Link>
      </Button>
    </div>
  );
}
