"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PasswordRules } from "@/components/password-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import { passwordProblem } from "@/lib/password";

type InvitePreview = {
  email: string;
  role: "client" | "member";
  inviterName: string;
  note: string | null;
  expiresAt: string;
  projects: Array<{ id: string; name: string }>;
};

export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = params.token;
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [problem, setProblem] = useState<{ title: string; body: string } | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    api<{ invite: InvitePreview }>(`/api/invites/preview/${encodeURIComponent(token)}`)
      .then((body) => setInvite(body.invite))
      .catch((caught: unknown) => {
        const code = caught instanceof ApiError ? messageCode(caught) : "";
        setProblem(problemCopy(code, caught instanceof Error ? caught.message : "This invite link is not valid."));
      });
  }, [token]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invite) return;
    const form = new FormData(event.currentTarget);
    const nextPassword = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    const issue = passwordProblem(nextPassword, invite.email);
    if (issue) {
      setError(issue);
      return;
    }
    if (nextPassword !== confirm) {
      setError("Those passwords don't match.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const body = await api<{ next: string }>(`/api/invites/accept/${encodeURIComponent(token)}`, {
        method: "POST",
        body: JSON.stringify({ name: String(form.get("name") ?? ""), password: nextPassword, confirm }),
      });
      router.push(body.next || "/");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the account.");
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="bg-bar">
        <div className="mx-auto flex h-16 max-w-[1100px] items-center px-4 lg:px-8">
          <Link href="/" className="font-display flex items-center gap-1.5 text-[22px] font-extrabold text-white">
            <span className="grid size-7 place-items-center rounded-lg bg-mango text-[15px] text-on-fill" aria-hidden="true">
              g
            </span>
            geeksja
            <span className="sr-only"> home</span>
          </Link>
        </div>
      </div>
      <div className="mx-auto grid max-w-[1100px] items-start gap-6 px-4 py-8 lg:grid-cols-[1fr_420px] lg:px-8 lg:py-14">
        <section className="min-w-0 rounded-[24px] bg-card p-5 lg:p-10">
          {problem ? (
            <>
              <h1 className="font-display text-[40px] leading-[0.98] font-extrabold lg:text-[56px]">{problem.title}</h1>
              <p className="mt-3 max-w-md text-[16px] text-muted-foreground">{problem.body}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild size="48">
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild variant="quiet" size="48">
                  <a href="mailto:gavin@geeksja.com">Email GeeksJA</a>
                </Button>
              </div>
            </>
          ) : null}
          {!problem && !invite ? <p className="text-sm text-muted-foreground">Checking this invite…</p> : null}
          {invite ? (
            <>
              <p className="text-[15px] text-muted-foreground">
                <span className="font-bold text-foreground">{invite.inviterName}</span> invited you to follow
              </p>
              <h1 className="font-display mt-4 text-[40px] leading-[0.98] font-extrabold lg:text-[56px]">
                {invite.projects.length === 1 ? invite.projects[0]?.name : invite.projects.length > 1 ? "Your projects" : "GeeksJA Hub"}
              </h1>
              <p className="mt-3 text-[16px] text-muted-foreground">
                {invite.projects.length > 1
                  ? `Set up your account for ${invite.projects.map((project) => project.name).join(", ")}.`
                  : "Set up your account and we'll take you straight to the project."}
              </p>
              {invite.note ? <p className="mt-4 max-w-md text-[16px]">{invite.note}</p> : null}
              <form onSubmit={onSubmit} className="mt-8 max-w-[440px] space-y-5">
                <div>
                  <Label htmlFor="name">Your name</Label>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    required
                    minLength={2}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-1.5 rounded-2xl"
                  />
                </div>
                <div>
                  <Label htmlFor="email">Email</Label>
                  <div className="mt-1.5 flex h-12 items-center gap-2 rounded-2xl bg-muted px-4 text-[16px]">
                    <span id="email" className="min-w-0 truncate">
                      {invite.email}
                    </span>
                    <span className="ml-auto shrink-0 text-[13px] font-bold">Verified by invite</span>
                  </div>
                </div>
                <div>
                  <Label htmlFor="password">Create a password</Label>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="mt-1.5 rounded-2xl"
                  />
                </div>
                <PasswordRules password={password} email={invite.email} />
                <div>
                  <Label htmlFor="confirm">Confirm password</Label>
                  <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="mt-1.5 rounded-2xl" />
                </div>
                {error ? (
                  <p className="text-sm text-destructive" role="alert">
                    {error}
                  </p>
                ) : null}
                <Button type="submit" size="48" className="w-full" disabled={pending}>
                  {pending ? "Creating…" : invite.projects[0] ? "Create account and open project" : "Create account"}
                </Button>
                <p className="text-[13px] text-ink-3">
                  This link works once and expires {new Date(invite.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.
                </p>
              </form>
            </>
          ) : null}
        </section>
        <aside className="relative overflow-hidden rounded-[24px] bg-hero p-6 text-white lg:p-8" aria-label="What you'll see">
          <h2 className="font-display text-[26px] font-bold">What you'll see</h2>
          <ul className="mt-4 space-y-4 text-[15px]">
            {[
              ["Where the project stands", "The current release and its stage, updated as the team works."],
              ["What needs you", "Questions from the team, in one list."],
              ["Tickets", "Report a bug or ask for a change, with photos."],
              ["Releases", "Notes for everything that ships."],
            ].map(([title, body]) => (
              <li key={title} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-mango text-on-fill" aria-hidden="true">
                  <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <span>
                  <span className="block font-bold">{title}</span>
                  <span className="text-on-hero">{body}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-[14px] text-on-hero">You'll only see projects that have been shared with you.</p>
        </aside>
      </div>
    </div>
  );
}

function messageCode(error: ApiError) {
  if (error.message.toLowerCase().includes("expired")) return "expired";
  if (error.message.toLowerCase().includes("cancelled")) return "revoked";
  if (error.message.toLowerCase().includes("already")) return "used";
  return "";
}

function problemCopy(code: string, fallback: string) {
  if (code === "expired" || fallback.toLowerCase().includes("expired")) {
    return {
      title: "This invite has expired",
      body: "Ask your GeeksJA contact to send a new one. Invites last 7 days.",
    };
  }
  if (code === "used" || fallback.toLowerCase().includes("already")) {
    return { title: "This invite was already used", body: "Sign in with the password you created." };
  }
  if (code === "revoked" || fallback.toLowerCase().includes("cancelled")) {
    return { title: "This invite was cancelled", body: "Ask your GeeksJA contact if you still need access." };
  }
  return { title: "This invite link is not valid", body: fallback };
}
