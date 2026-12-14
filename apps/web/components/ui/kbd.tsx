import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Kbd({
  children,
  tone = "light",
  className,
}: {
  children: ReactNode;
  tone?: "light" | "dark";
  className?: string;
}) {
  return (
    <kbd
      className={cn(
        "inline-grid h-6 min-w-6 place-items-center rounded-md px-1.5 font-sans text-[12px] font-semibold",
        tone === "dark" ? "bg-white/10 text-white/80" : "border border-border bg-muted text-ink-3",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
