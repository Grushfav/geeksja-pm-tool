import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      className={cn("rounded-lg border border-border bg-card text-card-foreground shadow-[0_1px_0_rgba(28,25,21,0.04)]", className)}
      {...props}
    />
  );
}
