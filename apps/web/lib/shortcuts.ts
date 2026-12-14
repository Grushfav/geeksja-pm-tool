import { staffMoves, ticketStatuses, type TicketStatus } from "./tickets";

export const SHORTCUTS_KEY = "geeksja-shortcuts";

export type KeyInput = {
  key: string;
  code: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  typing: boolean;
  singleKeys: boolean;
  repeat: boolean;
};

export type Place = {
  pathname: string;
  staff: boolean;
  chord: "g" | null;
};

export type Shortcut =
  | { type: "palette" }
  | { type: "help" }
  | { type: "theme" }
  | { type: "go"; href: string }
  | { type: "create"; href: string }
  | { type: "move" }
  | { type: "reply" }
  | { type: "note" }
  | { type: "composer-toggle" }
  | { type: "assign" }
  | { type: "status" };

export const shortcutRows = [
  ["⌘K or Ctrl+K", "Open the command menu", "Everywhere"],
  ["?", "Show these shortcuts", "Everywhere"],
  ["G then H, P, T, R", "Home, Projects, Tickets, Releases", "Everywhere"],
  ["Shift+D", "Switch light and dark", "Everywhere"],
  ["N", "New ticket, or a new feature on the board", "Project pages"],
  ["M", "Move the focused card", "Board"],
  ["Enter", "Open the focused card", "Board"],
  ["R and N", "Reply, or write a team note", "Ticket"],
  ["⌘/ or Ctrl+/", "Switch reply and team note", "Ticket composer"],
  ["⌘Enter", "Send", "Ticket composer"],
  ["I and S", "Assign to me, change status", "Ticket, staff"],
] as const;

// shortcut: the switch lives in this browser only, upgrade when account settings are stored for the user
export function readSingleKeys(storage: { getItem(key: string): string | null } | null) {
  if (!storage) return true;
  return storage.getItem(SHORTCUTS_KEY) !== "off";
}

export function projectIdFrom(pathname: string) {
  const match = /^\/projects\/([^/]+)/.exec(pathname);
  if (!match || match[1] === "new") return null;
  return match[1];
}

export function isTicketPage(pathname: string) {
  return /^\/projects\/[^/]+\/tickets\/[^/]+$/.test(pathname);
}

export function isBoard(pathname: string) {
  return /^\/projects\/[^/]+\/board$/.test(pathname);
}

/** Staff get a new feature only on the board. Clients get a new ticket on any project page. */
export function createHref(pathname: string, staff: boolean) {
  const id = projectIdFrom(pathname);
  if (!id || isTicketPage(pathname)) return null;
  if (staff) return isBoard(pathname) ? `/projects/${id}/features/new` : null;
  return `/projects/${id}/tickets/new`;
}

export function nextTicketStatus(from: TicketStatus): TicketStatus | null {
  const allowed = new Set(staffMoves(from));
  const index = ticketStatuses.indexOf(from);
  for (const status of ticketStatuses.slice(index + 1)) {
    if (status !== "closed" && allowed.has(status)) return status;
  }
  return staffMoves(from).find((status) => status !== "closed") ?? null;
}

export function filterCommands<T extends { label: string; hint?: string }>(items: T[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle));
}

export function matchShortcut(input: KeyInput, place: Place): { chord: "g" | null; action: Shortcut | null } {
  if (input.repeat) return { chord: place.chord, action: null };
  const command = input.meta || input.ctrl;
  if (command && !input.alt && input.key.toLowerCase() === "k") {
    return { chord: null, action: { type: "palette" } };
  }
  if (command && !input.alt && input.key === "/" && !input.typing && place.staff && isTicketPage(place.pathname)) {
    return { chord: null, action: { type: "composer-toggle" } };
  }
  if (command || input.alt || input.typing || !input.singleKeys) {
    return { chord: input.typing ? null : place.chord, action: null };
  }

  if (place.chord === "g") {
    const href = goHref(input.key.toLowerCase());
    if (href) return { chord: null, action: { type: "go", href } };
    return matchShortcut(input, { ...place, chord: null });
  }

  if ((input.code === "KeyD" && input.shift) || input.key === "D") {
    return { chord: null, action: { type: "theme" } };
  }
  if (input.key === "?") return { chord: null, action: { type: "help" } };
  if (input.key.toLowerCase() === "g" && !input.shift) return { chord: "g", action: null };

  const ticket = isTicketPage(place.pathname);
  const key = input.key.toLowerCase();
  if (ticket && key === "r") return { chord: null, action: { type: "reply" } };
  if (ticket && place.staff && key === "n") return { chord: null, action: { type: "note" } };
  if (ticket && place.staff && key === "i") return { chord: null, action: { type: "assign" } };
  if (ticket && place.staff && key === "s" && !input.shift) return { chord: null, action: { type: "status" } };
  if (isBoard(place.pathname) && key === "m") return { chord: null, action: { type: "move" } };

  const href = key === "n" ? createHref(place.pathname, place.staff) : null;
  if (href) return { chord: null, action: { type: "create", href } };
  return { chord: null, action: null };
}

function goHref(key: string) {
  if (key === "h") return "/";
  if (key === "p") return "/projects";
  if (key === "t") return "/tickets";
  if (key === "r") return "/releases";
  return null;
}

export function isTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    const skip = ["checkbox", "radio", "button", "submit", "file", "range", "color"];
    return !skip.includes(target.type);
  }
  return false;
}
