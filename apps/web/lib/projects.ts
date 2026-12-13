export const projectStatuses = ["draft", "active", "paused", "archived"] as const;
export const projectVisibilities = ["internal", "shared"] as const;

export type ProjectStatus = (typeof projectStatuses)[number];
export type ProjectVisibility = (typeof projectVisibilities)[number];

export type Project = {
  id: string;
  name: string;
  slug: string;
  summary: string | null;
  description: string | null;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
};

export type Attachment = {
  id: string;
  projectId: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
};

export const statusLabel: Record<ProjectStatus, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  archived: "Archived",
};

export const visibilityLabel: Record<ProjectVisibility, string> = {
  internal: "Members only",
  shared: "Shared with clients",
};

export function formatWhen(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
