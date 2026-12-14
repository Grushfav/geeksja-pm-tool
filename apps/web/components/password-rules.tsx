import { passwordChecks } from "@/lib/password";

export function PasswordRules({ password, email }: { password: string; email?: string }) {
  const checks = passwordChecks(password, email);
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]" aria-label="Password requirements">
      {checks.map((check) => (
        <li key={check.id} className="flex items-center gap-2">
          <span
            className={
              check.met
                ? "grid size-5 place-items-center rounded-full bg-mint text-on-fill"
                : "grid size-5 place-items-center rounded-full border-2 border-input text-transparent"
            }
            aria-hidden="true"
          >
            <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </span>
          <span>
            <span className="sr-only">{check.met ? "Met: " : "Not yet: "}</span>
            {check.label}
          </span>
        </li>
      ))}
    </ul>
  );
}
