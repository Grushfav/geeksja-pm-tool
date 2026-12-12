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
