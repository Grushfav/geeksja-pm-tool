"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthSplit } from "@/components/auth-split";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/request-password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: String(form.get("email") ?? ""),
        redirectTo: `${window.location.origin}/reset-password`,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      setError(body.message || body.error || "Could not send the reset email.");
      setPending(false);
      return;
    }
    setSent(true);
    setPending(false);
  }

  return (
    <AuthSplit>
      <h1 className="font-display text-[40px] leading-none font-extrabold lg:text-[48px]">Forgot your password?</h1>
      <p className="mt-2 text-[16px] text-muted-foreground">We'll email you a link that expires in one hour.</p>
      {sent ? (
        <p className="mt-8 text-[16px]" role="status">
          If that email matches an account, the reset link is on its way.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required className="mt-1.5 rounded-2xl" />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="48" className="w-full" disabled={pending}>
            {pending ? "Sending…" : "Send reset link"}
          </Button>
        </form>
      )}
      <p className="mt-8 text-[15px]">
        <Link href="/login" className="font-semibold text-link underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </AuthSplit>
  );
}
