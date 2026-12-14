export type HubNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationPreferences = {
  featuresInApp: boolean;
  featuresPush: boolean;
  updatesInApp: boolean;
  updatesPush: boolean;
  commentsInApp: boolean;
  commentsPush: boolean;
  ticketsInApp: boolean;
  ticketsPush: boolean;
  releasesInApp: boolean;
  releasesPush: boolean;
  featuresEmail: boolean;
  updatesEmail: boolean;
  commentsEmail: boolean;
  ticketsEmail: boolean;
  releasesEmail: boolean;
};

export const preferenceCategories = [
  {
    id: "features",
    label: "Features",
    hint: "Status changes and new assignments.",
    inApp: "featuresInApp",
    push: "featuresPush",
    email: "featuresEmail",
  },
  {
    id: "updates",
    label: "Updates",
    hint: "Progress notes on a feature you are part of.",
    inApp: "updatesInApp",
    push: "updatesPush",
    email: "updatesEmail",
  },
  {
    id: "comments",
    label: "Comments",
    hint: "Replies on a feature or update you wrote, joined, or are assigned to.",
    inApp: "commentsInApp",
    push: "commentsPush",
    email: "commentsEmail",
  },
  {
    id: "tickets",
    label: "Tickets",
    hint: "New tickets, assignments, status changes, and messages.",
    inApp: "ticketsInApp",
    push: "ticketsPush",
    email: "ticketsEmail",
  },
  {
    id: "releases",
    label: "Releases",
    hint: "When a release is published on a project you can see.",
    inApp: "releasesInApp",
    push: "releasesPush",
    email: "releasesEmail",
  },
] as const;

export type PreferenceKey =
  | (typeof preferenceCategories)[number]["inApp"]
  | (typeof preferenceCategories)[number]["push"]
  | (typeof preferenceCategories)[number]["email"];

export function notificationHref(link: string | null) {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return "/notifications";
  return link;
}

export function formatAgo(value: string, now = Date.now()) {
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(then);
}

export function notificationsChanged() {
  window.dispatchEvent(new Event("geeksja-notifications"));
}

export function base64UrlToBytes(value: string) {
  const cleaned = value.replaceAll("-", "+").replaceAll("_", "/");
  const pad = cleaned.length % 4 === 0 ? "" : "=".repeat(4 - (cleaned.length % 4));
  const binary = atob(cleaned + pad);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}
