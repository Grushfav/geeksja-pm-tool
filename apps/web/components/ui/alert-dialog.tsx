"use client";

import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { useState, type ComponentProps } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root {...props} />;
}

export function AlertDialogTrigger(props: ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger {...props} />;
}

export function AlertDialogContent({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/50" />
      <AlertDialogPrimitive.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 w-[min(100%-1.5rem,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-card p-6 text-card-foreground shadow-pop",
          className,
        )}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}

export function AlertDialogTitle({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title className={cn("font-display text-[22px] font-bold leading-tight", className)} {...props} />;
}

export function AlertDialogDescription({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description className={cn("mt-2 text-base leading-relaxed text-muted-foreground", className)} {...props} />
  );
}

export function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mt-6 flex flex-wrap justify-end gap-2", className)} {...props} />;
}

export function AlertDialogCancel({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return <AlertDialogPrimitive.Cancel className={cn(buttonVariants({ variant: "outline", size: "44" }), className)} type="button" {...props} />;
}

export function AlertDialogAction({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Action>) {
  return <AlertDialogPrimitive.Action className={cn(buttonVariants({ variant: "danger", size: "44" }), className)} type="button" {...props} />;
}

export function DangerMenu({
  label = "More",
  title,
  description,
  confirmLabel = "Delete",
  onConfirm,
  onArchive,
  archiveLabel = "Archive",
  phrase,
  consequences,
  size = "44",
  variant = "outline",
}: {
  label?: string;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onArchive?: () => void;
  archiveLabel?: string;
  phrase?: string;
  consequences?: string[];
  size?: "default" | "sm" | "lg" | "40" | "44" | "48";
  variant?: "default" | "outline" | "ghost" | "destructive" | "danger" | "quiet";
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const confirmed = !phrase || typed.trim() === phrase;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant={variant} size={size} aria-haspopup="menu">
            {label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onArchive ? <DropdownMenuItem onSelect={() => onArchive()}>{archiveLabel}</DropdownMenuItem> : null}
          <DropdownMenuItem
            className="text-destructive data-[highlighted]:text-destructive"
            onSelect={() => {
              window.setTimeout(() => setOpen(true), 0);
            }}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTyped("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
          {consequences && consequences.length > 0 ? (
            <ul className="mt-3 grid gap-1 text-[15px]">
              {consequences.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          {phrase ? (
            <label className="mt-4 grid gap-1 text-sm font-medium">
              Type {phrase} to confirm
              <input
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                className="h-12 rounded-2xl border border-input bg-background px-3 text-base"
                autoComplete="off"
              />
            </label>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {onArchive ? (
              <Button
                type="button"
                variant="outline"
                size="44"
                onClick={() => {
                  setOpen(false);
                  onArchive();
                }}
              >
                Archive instead
              </Button>
            ) : null}
            <AlertDialogAction disabled={!confirmed} onClick={onConfirm}>
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel = "Delete",
  onConfirm,
  variant = "destructive",
  size = "default",
  disabled,
}: {
  label: string;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  variant?: "default" | "outline" | "ghost" | "destructive" | "danger" | "quiet";
  size?: "default" | "sm" | "lg" | "40" | "44" | "48";
  disabled?: boolean;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant={variant} size={size} disabled={disabled}>
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
