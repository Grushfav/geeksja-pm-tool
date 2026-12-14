import Link from "next/link";
import { AuthSplit } from "@/components/auth-split";
import { Button } from "@/components/ui/button";

export default function RegisterPage() {
  return (
    <AuthSplit>
      <h1 className="font-display text-[40px] leading-none font-extrabold lg:text-[48px]">GeeksJA Hub is invite-only</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-muted-foreground">
        There is no public sign-up. Ask your GeeksJA contact for an invite, then open the link in that email to set your name and password.
      </p>
      <p className="mt-6">
        <a className="font-semibold text-link underline underline-offset-4" href="mailto:gavin@geeksja.com">
          Email gavin@geeksja.com
        </a>
      </p>
      <Button asChild size="48" className="mt-8 w-full">
        <Link href="/login">Sign in</Link>
      </Button>
    </AuthSplit>
  );
}
