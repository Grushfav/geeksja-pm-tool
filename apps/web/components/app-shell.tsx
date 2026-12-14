"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NotificationBell } from "@/components/notification-bell";
import { ShortcutSetting } from "@/components/power-keys";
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
              <SearchTrigger />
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
    </header>
  );
}

function SearchTrigger() {
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        className="hidden h-10 w-56 items-center gap-2 rounded-full bg-white/10 pr-1.5 pl-3 text-[14px] text-white/80 xl:flex"
        onClick={() => window.dispatchEvent(new Event("geeksja-command"))}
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
        aria-label="Search and commands"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        className="grid size-11 place-items-center rounded-full text-white xl:hidden"
        onClick={() => window.dispatchEvent(new Event("geeksja-command"))}
      >
        <SearchIcon className="size-5" />
      </button>
    </>
  );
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
        <ShortcutSetting />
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
