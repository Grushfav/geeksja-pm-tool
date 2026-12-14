"use client";

import { useTheme } from "next-themes";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Kbd } from "@/components/ui/kbd";
import { api } from "@/lib/api";
import { authClient, canWrite, roleOf } from "@/lib/auth-client";
import type { Project } from "@/lib/projects";
import {
  SHORTCUTS_KEY,
  filterCommands,
  isTextField,
  matchShortcut,
  projectIdFrom,
  readSingleKeys,
  shortcutRows,
  type Shortcut,
} from "@/lib/shortcuts";
import type { Ticket } from "@/lib/tickets";
import { cn } from "@/lib/utils";

type Item = { id: string; label: string; hint?: string; href?: string; run?: () => void };

export function PowerKeys() {
  const pathname = usePathname();
  const router = useRouter();
  const { data } = authClient.useSession();
  const staff = canWrite(roleOf(data?.user));
  const signedIn = Boolean(data?.user);
  const { resolvedTheme, setTheme } = useTheme();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const chord = useRef<"g" | null>(null);
  const place = useRef({ pathname, staff });
  place.current = { pathname, staff };

  useEffect(() => {
    chord.current = null;
  }, [pathname]);

  useEffect(() => {
    function openPalette() {
      setHelp(false);
      setPalette(true);
    }
    function onKey(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          setPalette(false);
          setHelp(false);
        }
        return;
      }
      const result = matchShortcut(
        {
          key: event.key,
          code: event.code,
          meta: event.metaKey,
          ctrl: event.ctrlKey,
          alt: event.altKey,
          shift: event.shiftKey,
          typing: isTextField(event.target),
          singleKeys: readSingleKeys(window.localStorage),
          repeat: event.repeat,
        },
        { ...place.current, chord: chord.current },
      );
      chord.current = result.chord;
      if (result.chord === "g") window.setTimeout(() => {
        if (chord.current === "g") chord.current = null;
      }, 1000);
      if (!result.action) {
        openFocusedCard(event);
        return;
      }
      event.preventDefault();
      run(result.action);
    }
    function run(action: Shortcut) {
      if (action.type === "palette") openPalette();
      if (action.type === "help") setHelp(true);
      if (action.type === "theme") setTheme(resolvedTheme === "dark" ? "light" : "dark");
      if (action.type === "go" || action.type === "create") router.push(action.href);
      if (action.type === "move") {
        const current = document.activeElement;
        const card = current instanceof Element ? current.closest("[data-feature]") : null;
        const button = card?.querySelector("button[aria-label^='Move ']");
        if (button instanceof HTMLButtonElement) button.click();
      }
      if (action.type === "reply" || action.type === "note" || action.type === "composer-toggle") {
        const detail = action.type === "composer-toggle" ? "toggle" : action.type;
        window.dispatchEvent(new CustomEvent("geeksja-composer", { detail }));
      }
      if (action.type === "assign" || action.type === "status") {
        window.dispatchEvent(new CustomEvent("geeksja-ticket", { detail: action.type }));
      }
    }
    window.addEventListener("geeksja-command", openPalette);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("geeksja-command", openPalette);
      document.removeEventListener("keydown", onKey);
    };
  }, [resolvedTheme, router, setTheme]);

  async function signOut() {
    await authClient.signOut();
    setPalette(false);
    router.push("/");
    router.refresh();
  }

  return (
    <>
      <CommandDialog
        open={palette}
        signedIn={signedIn}
        staff={staff}
        pathname={pathname}
        onClose={() => setPalette(false)}
        onTheme={() => {
          setTheme(resolvedTheme === "dark" ? "light" : "dark");
          setPalette(false);
        }}
        onHelp={() => {
          setPalette(false);
          setHelp(true);
        }}
        onSignOut={() => void signOut()}
      />
      <HelpDialog open={help} onClose={() => setHelp(false)} />
    </>
  );
}

function openFocusedCard(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
  if (!readSingleKeys(window.localStorage) || isTextField(event.target)) return;
  if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return;
  const current = event.target instanceof Element ? event.target : null;
  const link = current?.closest("[data-feature]")?.querySelector("a");
  if (!(link instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  link.click();
}

export function ShortcutSetting() {
  const [on, setOn] = useState(true);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setOn(readSingleKeys(window.localStorage));
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 text-[15px] font-semibold">
      Single-key shortcuts
      <input
        type="checkbox"
        className="size-5 accent-primary"
        checked={on}
        onChange={(event) => {
          const next = event.target.checked;
          window.localStorage.setItem(SHORTCUTS_KEY, next ? "on" : "off");
          setOn(next);
          window.dispatchEvent(new Event("geeksja-shortcuts"));
        }}
      />
    </label>
  );
}

function CommandDialog({
  open,
  signedIn,
  staff,
  pathname,
  onClose,
  onTheme,
  onHelp,
  onSignOut,
}: {
  open: boolean;
  signedIn: boolean;
  staff: boolean;
  pathname: string;
  onClose: () => void;
  onTheme: () => void;
  onHelp: () => void;
  onSignOut: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Item[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    if (!signedIn) {
      setRemote([]);
      return;
    }
    let stopped = false;
    const tickets = staff ? "/api/tickets" : "/api/tickets/mine";
    Promise.all([
      api<{ projects: Project[] }>("/api/projects").catch(() => ({ projects: [] as Project[] })),
      api<{ tickets: Ticket[] }>(tickets).catch(() => ({ tickets: [] as Ticket[] })),
    ]).then(([projects, queue]) => {
      if (stopped) return;
      setRemote([
        ...projects.projects.slice(0, 20).map((project) => ({
          id: `project-${project.id}`,
          label: project.name,
          hint: "Project",
          href: `/projects/${project.id}`,
        })),
        ...queue.tickets.slice(0, 20).map((ticket) => ({
          id: `ticket-${ticket.id}`,
          label: ticket.title,
          hint: ticket.projectName,
          href: `/projects/${ticket.projectId}/tickets/${ticket.id}`,
        })),
      ]);
    });
    return () => {
      stopped = true;
    };
  }, [open, signedIn, staff]);

  const projectId = projectIdFrom(pathname);
  const items: Item[] = [
    ...(signedIn
      ? [
          { id: "home", label: "Home", hint: "Jump", href: "/" },
          { id: "projects", label: "Projects", hint: "Jump", href: "/projects" },
          { id: "tickets", label: "Tickets", hint: "Jump", href: "/tickets" },
          { id: "releases", label: "Releases", hint: "Jump", href: "/releases" },
          { id: "inbox", label: "Inbox", hint: "Jump", href: "/notifications" },
        ]
      : [{ id: "sign-in", label: "Sign in", hint: "Account", href: "/login" }]),
    ...(projectId ? [{ id: "new-ticket", label: "New ticket", hint: "Create", href: `/projects/${projectId}/tickets/new` }] : []),
    ...(projectId && staff
      ? [{ id: "new-feature", label: "New feature", hint: "Create", href: `/projects/${projectId}/features/new` }]
      : []),
    { id: "theme", label: "Switch light and dark", hint: "Action", run: onTheme },
    { id: "help", label: "Keyboard shortcuts", hint: "Action", run: onHelp },
    ...(signedIn ? [{ id: "sign-out", label: "Sign out", hint: "Account", run: onSignOut }] : []),
    ...remote,
  ];
  const shown = filterCommands(items, query).slice(0, 12);
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  function go(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.run) item.run();
    else if (item.href) router.push(item.href);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, shown.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(shown[current]);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command menu"
      className="fixed top-[10vh] left-1/2 z-50 m-0 w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-[24px] border border-border bg-card p-3 text-foreground shadow-pop"
      onClose={onClose}
    >
      <label className="sr-only" htmlFor="command-query">
        Search or jump to
      </label>
      <input
        id="command-query"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Search or jump to"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={shown[current] ? `${listId}-${shown[current].id}` : undefined}
        autoComplete="off"
        className="h-12 w-full rounded-2xl border border-input bg-card px-4 text-base"
      />
      <ul id={listId} role="listbox" aria-label="Commands" className="mt-2 max-h-80 overflow-auto">
        {shown.length === 0 ? <li className="px-3 py-4 text-[15px] text-muted-foreground">Nothing matches.</li> : null}
        {shown.map((item, index) => (
          <li key={item.id} id={`${listId}-${item.id}`} role="option" aria-selected={index === current}>
            <button
              type="button"
              className={cn(
                "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left",
                index === current && "bg-muted",
              )}
              onMouseEnter={() => setActive(index)}
              onClick={() => go(item)}
            >
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{item.label}</span>
              {item.hint ? <span className="shrink-0 text-[13px] text-ink-3">{item.hint}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}

function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shortcuts-heading"
      className="fixed top-[8vh] left-1/2 z-50 m-0 max-h-[84vh] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 overflow-auto rounded-[24px] border border-border bg-card p-5 text-foreground shadow-pop"
      onClose={onClose}
    >
      <h2 id="shortcuts-heading" className="font-display text-[28px] font-bold">
        Keyboard shortcuts
      </h2>
      <p className="mt-2 text-[15px] text-muted-foreground">Letter keys stay quiet while you are typing in a field.</p>
      <ShortcutSetting />
      <ul className="mt-2">
        {shortcutRows.map(([keys, action, where]) => (
          <li key={keys} className="grid gap-1 border-t border-border py-3 sm:grid-cols-[10rem_1fr_7rem] sm:items-baseline">
            <span className="font-semibold">{keys}</span>
            <span>{action}</span>
            <span className="text-[13px] text-ink-3">{where}</span>
          </li>
        ))}
      </ul>
      <form method="dialog" className="mt-2">
        <button type="submit" className="h-11 rounded-full px-4 text-[15px] font-semibold hover:bg-muted">
          Close <Kbd>esc</Kbd>
        </button>
      </form>
    </dialog>
  );
}
