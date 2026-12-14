"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { NotificationBell } from "@/components/notification-bell";
import { ReleasePublishQueue } from "@/components/release-publish-queue";
import { Avatar, initials } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { authClient, canWrite, roleLabel, roleOf } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string };

function current(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data } = authClient.useSession();
  const signedIn = Boolean(data?.user);
  const bare =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/invite/");
  if (bare) {
    return (
      <main id="content" tabIndex={-1} className="min-h-screen outline-none">
        {children}
      </main>
    );
  }

  return (
    <>
      <AppTopBar />
      {signedIn ? <ReleasePublishQueue /> : null}
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1360px] px-3 py-6 pb-[calc(8rem+env(safe-area-inset-bottom))] outline-none lg:px-8 lg:py-10 lg:pb-10"
      >
        {children}
      </main>
      {signedIn ? <MobileTabBar /> : null}
    </>
  );
}

function AppTopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const user = data?.user;
  const role = roleOf(user);
  const staff = canWrite(role);
  const menuRef = useRef<HTMLDialogElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const commandRef = useRef<HTMLDialogElement>(null);
  const shortcutsRef = useRef<HTMLDialogElement>(null);
  const [commandQuery, setCommandQuery] = useState("");
  const { theme, setTheme } = useTheme();

  const links: NavItem[] = user
    ? [
        { href: "/", label: "Home" },
        { href: "/projects", label: "Projects" },
        { href: "/tickets", label: "Tickets" },
        ...(staff
          ? [
              { href: "/roadmap", label: "Roadmap" },
              { href: "/releases", label: "Releases" },
            ]
          : []),
      ]
    : [];

  useEffect(() => {
    if (menuRef.current?.open) menuRef.current.close();
  }, [pathname]);

  useEffect(() => {
    let goPending = false;
    let goTimer: ReturnType<typeof setTimeout> | undefined;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        commandRef.current?.showModal();
        setCommandQuery("");
      }
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable);
      if (event.key === "?" && !typing) shortcutsRef.current?.showModal();
      if (event.shiftKey && event.key.toLowerCase() === "d" && !typing) {
        setTheme(theme === "dark" ? "light" : "dark");
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (goPending) {
        goPending = false;
        if (goTimer) clearTimeout(goTimer);
        const destination: Record<string, string> = { h: "/", p: "/projects", t: "/tickets", r: "/releases" };
        if (destination[key]) router.push(destination[key]);
      } else if (key === "g") {
        goPending = true;
        goTimer = setTimeout(() => { goPending = false; }, 900);
      }
      if (key === "n") {
        const project = pathname.match(/^\/projects\/([^/]+)/);
        if (project) router.push(staff ? `/projects/${project[1]}/features/new` : `/projects/${project[1]}/tickets/new`);
      }
      if (key === "m" && pathname.includes("/board")) {
        const active = document.activeElement;
        const card = active instanceof HTMLElement ? active.closest("article") : null;
        card?.querySelector<HTMLButtonElement>('button[aria-label^="Move "]')?.click();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); if (goTimer) clearTimeout(goTimer); };
  }, [theme, setTheme, router]);

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  function openMenu() {
    if (!menuRef.current?.open) menuRef.current?.showModal();
    setMenuOpen(true);
  }

  return (
    <header className="sticky top-0 z-30 bg-bar text-white dark:border-b dark:border-border">
      <div className="flex h-16 items-center gap-2 px-3 lg:px-8">
        {user ? (
          <button
            ref={menuButtonRef}
            type="button"
            className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/10 lg:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={openMenu}
          >
            <MenuIcon />
          </button>
        ) : null}
        <Link href="/" className="font-display flex items-center gap-1.5 text-[22px] font-extrabold text-white">
          <span className="grid size-7 place-items-center rounded-lg bg-mango text-[15px] text-on-fill" aria-hidden="true">
            g
          </span>
          geeksja
          <span className="sr-only"> home</span>
        </Link>
        {user ? (
          <nav aria-label="Main" className="ml-4 hidden min-w-0 gap-1 lg:flex">
            {links.map((item) => {
              const active = current(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "grid h-10 shrink-0 place-items-center rounded-full px-3.5 text-[14px]",
                    active ? "bg-white font-semibold text-on-fill" : "text-white/80 hover:text-white",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {user ? (
            <>
              <SearchTrigger onClick={() => commandRef.current?.showModal()} />
              <NotificationBell />
              <AccountMenu name={user.name} role={roleLabel(role)} onSignOut={signOut}>
                <button type="button" className="ml-1 grid size-11 place-items-center rounded-full" aria-label={`${initials(user.name)}, Account, ${user.name}`}>
                  <Avatar name={user.name} size={36} />
                </button>
              </AccountMenu>
            </>
          ) : !isPending ? (
            <Link
              href="/login"
              className="grid h-10 place-items-center rounded-full bg-white px-4 text-[14px] font-semibold text-on-fill"
            >
              Sign in
            </Link>
          ) : null}
        </div>
      </div>
      {user ? (
        <dialog
          ref={menuRef}
          aria-label="Menu"
          className="fixed top-20 left-3 z-50 m-0 w-64 rounded-2xl border border-border bg-card p-3 text-foreground shadow-pop backdrop:bg-foreground/50"
          onClose={() => {
            setMenuOpen(false);
            menuButtonRef.current?.focus();
          }}
        >
          <nav aria-label="Main" className="grid gap-1">
            {links.map((item) => {
              const active = current(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-12 items-center rounded-full px-4 text-[15px] font-semibold",
                    active ? "bg-foreground text-background" : "hover:bg-muted",
                  )}
                  onClick={() => menuRef.current?.close()}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <form method="dialog" className="mt-2">
            <button type="submit" className="h-11 w-full rounded-full text-[15px] font-semibold hover:bg-muted">
              Close
            </button>
          </form>
        </dialog>
      ) : null}
      {user ? <CommandMenu dialogRef={commandRef} query={commandQuery} setQuery={setCommandQuery} staff={staff} theme={theme} setTheme={setTheme} /> : null}
      {user ? <ShortcutHelp dialogRef={shortcutsRef} /> : null}
    </header>
  );
}

function SearchTrigger({ onClick }: { onClick: () => void }) {
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className="hidden h-10 w-56 items-center gap-2 rounded-full bg-white/10 pr-1.5 pl-3 text-[14px] text-white/80 disabled:opacity-100 xl:flex"
      >
        <SearchIcon />
        <span className="truncate">Search or jump to</span>
        <span className="ml-auto flex gap-0.5">
          <Kbd tone="dark">⌘</Kbd>
          <Kbd tone="dark">K</Kbd>
        </span>
      </button>
      <button
        type="button"
        onClick={onClick}
        aria-label="Search and commands"
        className="grid size-11 place-items-center rounded-full text-white disabled:opacity-100 xl:hidden"
      >
        <SearchIcon className="size-5" />
      </button>
    </>
  );
}

function CommandMenu({ dialogRef, query, setQuery, staff, theme, setTheme }: { dialogRef: React.RefObject<HTMLDialogElement | null>; query: string; setQuery: (value: string) => void; staff: boolean; theme: string | undefined; setTheme: (theme: string) => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const commands = [
    { label: "Home", href: "/", keywords: "dashboard" },
    { label: "Projects", href: "/projects", keywords: "work" },
    { label: "Tickets", href: "/tickets", keywords: "support" },
    { label: "Inbox", href: "/notifications", keywords: "notifications" },
    ...(staff ? [{ label: "Roadmap", href: "/roadmap", keywords: "features" }, { label: "Releases", href: "/releases", keywords: "changelog" }] : []),
  ].filter((item) => `${item.label} ${item.keywords}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focus = () => inputRef.current?.focus();
    dialog.addEventListener("close", focus);
    return () => dialog.removeEventListener("close", focus);
  }, [dialogRef]);
  return <dialog ref={dialogRef} aria-label="Command menu" className="fixed inset-0 m-auto w-[min(92vw,36rem)] rounded-2xl border border-border bg-card p-0 text-foreground shadow-pop backdrop:bg-foreground/50" onClick={(event) => { if (event.target === dialogRef.current) dialogRef.current?.close(); }}>
    <div className="border-b border-border p-4"><label className="sr-only" htmlFor="command-search">Search commands</label><input id="command-search" ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages and actions…" className="h-12 w-full rounded-xl border border-input bg-background px-4 text-base" onKeyDown={(event) => { if (event.key === "Escape") dialogRef.current?.close(); if (event.key === "Enter" && commands[0]) { event.preventDefault(); router.push(commands[0].href); dialogRef.current?.close(); } }} /></div>
    <ul className="max-h-80 overflow-auto p-2">{commands.map((item) => <li key={item.href}><button className="flex h-12 w-full items-center rounded-xl px-4 text-left hover:bg-muted" onClick={() => { router.push(item.href); dialogRef.current?.close(); }}>{item.label}<span className="ml-auto text-sm text-muted-foreground">Go to page</span></button></li>)}<li><button className="flex h-12 w-full items-center rounded-xl px-4 text-left hover:bg-muted" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>Switch to {theme === "dark" ? "light" : "dark"} mode<span className="ml-auto text-sm text-muted-foreground">Shift+D</span></button></li>{commands.length === 0 ? <li className="px-4 py-6 text-sm text-muted-foreground">No matching commands.</li> : null}</ul>
    <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">↑↓ to browse · Enter to open · Esc to close</div>
  </dialog>;
}

function ShortcutHelp({ dialogRef }: { dialogRef: React.RefObject<HTMLDialogElement | null> }) {
  const rows = [["⌘/Ctrl + K", "Open command menu"], ["?", "Show keyboard shortcuts"], ["G then H", "Go to Home"], ["G then P", "Go to Projects"], ["G then T", "Go to Tickets"], ["G then R", "Go to Releases"], ["N", "Create ticket or feature on a project"], ["M", "Open Move menu for focused board card"], ["Shift + D", "Switch light and dark mode"]];
  return <dialog ref={dialogRef} aria-labelledby="shortcut-title" className="fixed inset-0 m-auto w-[min(92vw,34rem)] rounded-2xl border border-border bg-card p-6 text-foreground shadow-pop backdrop:bg-foreground/50"><h2 id="shortcut-title" className="font-display text-2xl font-bold">Keyboard shortcuts</h2><dl className="mt-4 divide-y divide-border">{rows.map(([key, action]) => <div key={key} className="flex items-center justify-between gap-4 py-3"><dt className="text-sm">{action}</dt><dd><Kbd>{key}</Kbd></dd></div>)}</dl><form method="dialog" className="mt-5 text-right"><button className="h-11 rounded-full bg-foreground px-5 font-semibold text-background">Done</button></form></dialog>;
}

function MobileTabBar() {
  const pathname = usePathname();
  const router = useRouter();
  const { data } = authClient.useSession();
  const user = data?.user;
  if (!user) return null;
  const role = roleLabel(roleOf(user));

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  const items: Array<NavItem & { icon: ReactNode }> = [
    { href: "/", label: "Home", icon: <HomeIcon /> },
    { href: "/projects", label: "Projects", icon: <ProjectsIcon /> },
    { href: "/tickets", label: "Tickets", icon: <TicketsIcon /> },
    { href: "/notifications", label: "Inbox", icon: <InboxIcon /> },
  ];

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-bar px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden dark:border-t dark:border-border"
    >
      {items.map((item) => {
        const active = current(item.href, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold",
              active ? "bg-mango text-on-fill" : "text-white/80",
            )}
          >
            {item.icon}
            {item.label}
          </Link>
        );
      })}
      <AccountMenu name={user.name} role={role} onSignOut={signOut} side="top" align="end">
        <button
          type="button"
          className="flex h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold text-white/80"
          aria-label={`${initials(user.name)}, Account, ${user.name}`}
        >
          <AccountIcon />
          Account
        </button>
      </AccountMenu>
    </nav>
  );
}

function AccountMenu({
  name,
  role,
  onSignOut,
  side = "bottom",
  align = "end",
  children,
}: {
  name: string;
  role: string;
  onSignOut: () => void;
  side?: "bottom" | "top";
  align?: "start" | "end";
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align}>
        <div className="px-3 py-2">
          <p className="text-[15px] font-semibold text-foreground">{name}</p>
          {role ? <p className="text-[13px] text-ink-3">{role}</p> : null}
        </div>
        <DropdownMenuItem
          onSelect={() => {
            onSignOut();
          }}
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function SearchIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M9 22V12h6v10" />
    </svg>
  );
}

function ProjectsIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />
    </svg>
  );
}

function TicketsIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </svg>
  );
}

function InboxIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}
