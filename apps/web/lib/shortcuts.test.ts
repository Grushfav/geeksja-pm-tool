import { describe, expect, it } from "vitest";
import { redirectApex } from "./apex";
import {
  createHref,
  filterCommands,
  matchShortcut,
  nextTicketStatus,
  readSingleKeys,
  type KeyInput,
  type Place,
} from "./shortcuts";

const baseKey: KeyInput = {
  key: "g",
  code: "KeyG",
  meta: false,
  ctrl: false,
  alt: false,
  shift: false,
  typing: false,
  singleKeys: true,
  repeat: false,
};

function press(key: Partial<KeyInput>, place: Partial<Place> = {}) {
  return matchShortcut({ ...baseKey, ...key }, { pathname: "/", staff: true, chord: null, ...place });
}

describe("matchShortcut", () => {
  it("opens the command menu on Cmd+K and Ctrl+K, including in a text field", () => {
    expect(press({ key: "k", code: "KeyK", meta: true, typing: true }).action).toEqual({ type: "palette" });
    expect(press({ key: "k", code: "KeyK", ctrl: true }).action).toEqual({ type: "palette" });
  });

  it("ignores single keys in a text field and when they are turned off", () => {
    expect(press({ key: "?", code: "Slash", shift: true, typing: true }).action).toBeNull();
    expect(press({ key: "?", code: "Slash", shift: true, singleKeys: false }).action).toBeNull();
    expect(press({ key: "?", code: "Slash", shift: true }).action).toEqual({ type: "help" });
  });

  it("toggles the theme on Shift+D and walks G then H, P, T, R", () => {
    expect(press({ key: "D", code: "KeyD", shift: true }).action).toEqual({ type: "theme" });
    expect(press({}).chord).toBe("g");
    expect(press({ key: "h", code: "KeyH" }, { chord: "g" }).action).toEqual({ type: "go", href: "/" });
    expect(press({ key: "p", code: "KeyP" }, { chord: "g" }).action).toEqual({ type: "go", href: "/projects" });
    expect(press({ key: "t", code: "KeyT" }, { chord: "g" }).action).toEqual({ type: "go", href: "/tickets" });
    expect(press({ key: "r", code: "KeyR" }, { chord: "g" }).action).toEqual({ type: "go", href: "/releases" });
  });

  it("creates a feature for staff on the board and a ticket for a client", () => {
    const board = "/projects/proj/board";
    const overview = "/projects/proj";
    expect(press({ key: "n", code: "KeyN" }, { pathname: board, staff: true }).action).toEqual({
      type: "create",
      href: "/projects/proj/features/new",
    });
    expect(press({ key: "n", code: "KeyN" }, { pathname: overview, staff: false }).action).toEqual({
      type: "create",
      href: "/projects/proj/tickets/new",
    });
    expect(createHref(overview, true)).toBeNull();
  });

  it("uses R and N for the ticket composer, and I and S for staff triage", () => {
    const ticket = "/projects/proj/tickets/tick";
    expect(press({ key: "r", code: "KeyR" }, { pathname: ticket }).action).toEqual({ type: "reply" });
    expect(press({ key: "n", code: "KeyN" }, { pathname: ticket }).action).toEqual({ type: "note" });
    expect(press({ key: "i", code: "KeyI" }, { pathname: ticket }).action).toEqual({ type: "assign" });
    expect(press({ key: "s", code: "KeyS" }, { pathname: ticket }).action).toEqual({ type: "status" });
    expect(press({ key: "/", code: "Slash", meta: true }, { pathname: ticket, staff: true }).action).toEqual({
      type: "composer-toggle",
    });
    expect(press({ key: "/", code: "Slash", meta: true, typing: true }, { pathname: ticket }).action).toBeNull();
  });

  it("moves the focused board card on M and does not repeat a held key", () => {
    expect(press({ key: "m", code: "KeyM" }, { pathname: "/projects/proj/board" }).action).toEqual({ type: "move" });
    expect(press({ key: "m", code: "KeyM", repeat: true }, { pathname: "/projects/proj/board" }).action).toBeNull();
  });
});

describe("nextTicketStatus", () => {
  it("steps forward and does not close a ticket", () => {
    expect(nextTicketStatus("open")).toBe("assigned");
    expect(nextTicketStatus("in_progress")).toBe("waiting_on_user");
    expect(nextTicketStatus("resolved")).toBe("open");
    expect(nextTicketStatus("closed")).toBe("open");
  });
});

describe("readSingleKeys", () => {
  it("stays on until the account setting stores off", () => {
    expect(readSingleKeys(null)).toBe(true);
    expect(readSingleKeys({ getItem: () => null })).toBe(true);
    expect(readSingleKeys({ getItem: () => "off" })).toBe(false);
  });
});

describe("filterCommands", () => {
  it("matches the label or the hint", () => {
    const items = [
      { label: "Courier App", hint: "Project" },
      { label: "Home", hint: "Jump" },
    ];
    expect(filterCommands(items, "cour")).toEqual([items[0]]);
    expect(filterCommands(items, "")).toEqual(items);
  });
});

describe("redirectApex", () => {
  it("sends bare geeksja.com to www and leaves every other host", () => {
    const current = new URL("http://geeksja.com/projects?q=1");
    expect(redirectApex("geeksja.com", current)).toBe("https://www.geeksja.com/projects?q=1");
    expect(redirectApex("www.geeksja.com", current)).toBeNull();
    expect(redirectApex("127.0.0.1:3000", current)).toBeNull();
  });
});
