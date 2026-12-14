import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    tone: {
      draft: "bg-secondary text-secondary-foreground",
      active: "bg-primary/12 text-primary",
      paused: "bg-gold-soft text-gold",
      archived: "bg-secondary text-muted-foreground",
      shared: "bg-primary/12 text-primary",
      internal: "bg-secondary text-secondary-foreground",
      backlog: "bg-secondary text-secondary-foreground",
      planned: "bg-gold-soft text-gold",
      development: "bg-primary/12 text-primary",
      testing: "bg-gold-soft text-gold",
      ready: "bg-primary/12 text-primary",
      released: "bg-secondary text-muted-foreground",
      scheduled: "bg-gold-soft text-gold",
      low: "bg-secondary text-muted-foreground",
      medium: "bg-secondary text-secondary-foreground",
      high: "bg-gold-soft text-gold",
      urgent: "bg-destructive/15 text-destructive",
      open: "bg-secondary text-secondary-foreground",
      assigned: "bg-gold-soft text-gold",
      investigating: "bg-gold-soft text-gold",
      in_progress: "bg-primary/12 text-primary",
      waiting_on_user: "bg-gold-soft text-gold",
      resolved: "bg-primary/12 text-primary",
      closed: "bg-secondary text-muted-foreground",
    },
  },
  defaultVariants: { tone: "draft" },
});

export function Badge({
  className,
  tone,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
