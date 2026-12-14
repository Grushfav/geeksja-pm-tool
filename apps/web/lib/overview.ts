import { featureStatuses, featureStatusLabel, type Feature, type FeatureStatus } from "./features";
import type { Release } from "./releases";

// shortcut: the hero marks every earlier stage done, even when cards remain there; show a mix when the track must match the board
export function currentStage(features: { status: FeatureStatus }[]): FeatureStatus | null {
  if (features.length === 0) return null;
  let best = -1;
  for (const feature of features) {
    if (feature.status === "released") continue;
    const index = featureStatuses.indexOf(feature.status);
    if (index > best) best = index;
  }
  if (best >= 0) return featureStatuses[best] ?? null;
  return "released";
}

export function stageLead(stage: FeatureStatus | null, openCount: number) {
  if (stage === null) return "No features on this project yet.";
  if (stage === "released") return "Every feature on this project is released.";
  const noun = openCount === 1 ? "feature is" : "features are";
  return `${openCount} ${noun} still open. The furthest stage with work is ${featureStatusLabel[stage]}.`;
}

export function waitingOnClient<T extends { status: string }>(tickets: T[]) {
  return tickets.filter((ticket) => ticket.status === "waiting_on_user");
}

export function openTickets<T extends { status: string }>(tickets: T[]) {
  return tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed");
}

function readyEnough(status: FeatureStatus) {
  return status === "ready" || status === "released";
}

type Checklist = {
  title: string;
  status: Release["status"] | null;
  releaseDate: string | null;
  done: number;
  total: number;
  items: Feature[];
  empty: string;
};

function byRemainingWork(a: Feature, b: Feature) {
  const rank = Number(readyEnough(a.status)) - Number(readyEnough(b.status));
  if (rank !== 0) return rank;
  return a.title.localeCompare(b.title);
}

/** Upcoming release when it has features; otherwise whatever is not released yet. */
export function checklistFor(releases: Release[], features: Feature[]): Checklist {
  const upcoming = releases
    .filter((release) => release.status !== "released")
    .sort((a, b) => dateKey(a).localeCompare(dateKey(b)))[0];
  if (upcoming) {
    const items = features.filter((feature) => feature.release?.id === upcoming.id).sort(byRemainingWork);
    if (items.length > 0) {
      const label = upcoming.name ? `${upcoming.version} · ${upcoming.name}` : upcoming.version;
      return {
        title: `${label} checklist`,
        status: upcoming.status,
        releaseDate: upcoming.releaseDate,
        done: items.filter((feature) => readyEnough(feature.status)).length,
        total: items.length,
        items,
        empty: "No features on this release yet.",
      };
    }
  }
  const items = features.filter((feature) => feature.status !== "released").sort(byRemainingWork);
  return {
    title: "Still open",
    status: null,
    releaseDate: null,
    done: items.filter((feature) => feature.status === "ready").length,
    total: items.length,
    items,
    empty: "Nothing in progress.",
  };
}

function dateKey(release: { releaseDate: string | null; releasedAt: string | null }) {
  return release.releaseDate ?? release.releasedAt?.slice(0, 10) ?? "9999-12-31";
}

export function barDate(release: { releaseDate: string | null; releasedAt: string | null }) {
  return release.releaseDate ?? release.releasedAt?.slice(0, 10) ?? null;
}

export function buildTimeline(releases: Release[], features: Feature[]) {
  const sorted = [...releases].sort(
    (a, b) => dateKey(a).localeCompare(dateKey(b)) || a.version.localeCompare(b.version, undefined, { numeric: true }),
  );
  const groups = sorted.map((release) => ({
    release,
    features: features.filter((feature) => feature.release?.id === release.id),
  }));
  const placed = new Set(groups.flatMap((group) => group.features.map((feature) => feature.id)));
  const loose = features
    .filter((feature) => !placed.has(feature.id))
    .sort((a, b) => featureStatuses.indexOf(a.status) - featureStatuses.indexOf(b.status) || a.title.localeCompare(b.title));
  return { groups, loose };
}

export function timelinePercent(day: string, start: string, end: string) {
  const a = dayNumber(start);
  const b = dayNumber(end);
  if (a === null || b === null) return 50;
  const t = dayNumber(day);
  if (t === null || b === a) return 50;
  return Math.min(92, Math.max(8, ((t - a) / (b - a)) * 100));
}

function dayNumber(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day);
}

export function localDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function monthLabel(day: string, withYear: boolean) {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: withYear ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, (month ?? 1) - 1, date ?? 1)));
}
