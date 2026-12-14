"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeNext } from "@/lib/api";
import type { Role } from "@/lib/auth-client";

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const role = String(form.get("role") ?? "client") as Role;
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
        role: role === "member" ? "member" : "client",
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
    if (!response.ok) {
      setError(body.message || body.error || "Could not create the account.");
      setPending(false);
      return;
    }
    router.push(safeNext(params.get("next")));
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 grid max-w-sm gap-4">
      <div className="grid gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" autoComplete="name" required minLength={2} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
        <p className="text-xs text-muted-foreground">At least 8 characters.</p>
      </div>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">I am</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="role" value="member" className="mt-1" />
          <span>A GeeksJA member, keeping project records</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="role" value="client" defaultChecked className="mt-1" />
          <span>A client, following work that is shared with me</span>
        </label>
      </fieldset>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create account"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Already have an account? <Link href="/login" className="text-primary underline-offset-4 hover:underline">Sign in</Link>
      </p>
    </form>
  );
}

export default function RegisterPage() {
  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Create an account</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        Members can add projects. Clients can read the ones marked shared. Admin access is granted from the server email list.
      </p>
      <Suspense fallback={<p className="mt-8 text-sm text-muted-foreground">Loading the form…</p>}>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
