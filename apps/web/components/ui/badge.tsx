import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const pill = "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-bold";

const badgeVariants = cva(pill, {
  variants: {
    tone: {
      draft: "bg-[var(--stage-backlog)] text-foreground",
      active: "bg-mint text-on-fill",
      paused: "bg-mango text-on-fill",
      archived: "bg-[var(--stage-backlog)] text-foreground",
      shared: "bg-lilac text-on-fill",
      internal: "bg-[var(--stage-backlog)] text-foreground",
      backlog: "bg-[var(--stage-backlog)] text-foreground",
      planned: "bg-[var(--stage-planned)] text-on-fill",
      development: "bg-[var(--stage-development)] text-white",
      testing: "bg-[var(--stage-testing)] text-on-fill",
      ready: "bg-[var(--stage-ready)] text-on-fill",
      released: "bg-[var(--stage-released)] text-background",
      scheduled: "bg-mango text-on-fill",
      low: "bg-[var(--stage-backlog)] text-foreground",
      medium: "bg-lilac text-on-fill",
      high: "bg-coral text-on-fill",
      urgent: "bg-coral text-on-fill",
      open: "bg-[var(--stage-backlog)] text-foreground",
      assigned: "bg-lilac text-on-fill",
      investigating: "bg-lilac text-on-fill",
      in_progress: "bg-[var(--stage-development)] text-white",
      waiting_on_user: "bg-mango text-on-fill",
      resolved: "bg-mint text-on-fill",
      closed: "bg-[var(--stage-released)] text-background",
    },
  },
  defaultVariants: { tone: "draft" },
});

export function Badge({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export const StatusPill = Badge;
