export const featureStatuses = ["backlog", "planned", "development", "testing", "ready", "released"] as const;
export const featurePriorities = ["low", "medium", "high", "urgent"] as const;

export type FeatureStatus = (typeof featureStatuses)[number];
export type FeaturePriority = (typeof featurePriorities)[number];

export type FeatureRelease = {
  id: string;
  version: string;
  name: string | null;
  status: "draft" | "scheduled" | "released";
};

export type Feature = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: FeatureStatus;
  priority: FeaturePriority;
  targetDate: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  position: number;
  number: number;
  release: FeatureRelease | null;
  createdAt: string;
  updatedAt: string;
};

export type FeatureUpdate = {
  id: string;
  featureId: string;
  featureTitle: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type Comment = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  featureId: string | null;
  featureUpdateId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Member = {
  id: string;
  name: string;
  role: string;
};

export type RoadmapColumn = {
  status: FeatureStatus;
  features: Feature[];
};

export type RoadmapProject = {
  id: string;
  name: string;
  visibility: "internal" | "shared";
  updatedAt: string;
  counts: Record<FeatureStatus, number>;
  highlights: Feature[];
};

export const featureStatusLabel: Record<FeatureStatus, string> = {
  backlog: "Backlog",
  planned: "Planned",
  development: "Development",
  testing: "Testing",
  ready: "Ready",
  released: "Released",
};

export const featurePriorityLabel: Record<FeaturePriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export function formatDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(year, month - 1, day),
  );
}

export function isPastTarget(value: string | null, status: FeatureStatus) {
  if (!value || status === "released") return false;
  const [year, month, day] = value.split("-").map(Number);
  const target = new Date(year, month - 1, day);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return target < start;
}

export function wasEdited(createdAt: string, updatedAt: string) {
  return new Date(updatedAt).getTime() - new Date(createdAt).getTime() > 1000;
}

/** Place a card at `index` in `status` after removing it from its current column. */
export function applyBoardMove(
  columns: RoadmapColumn[],
  featureId: string,
  status: FeatureStatus,
  index: number,
  release?: Feature["release"] | null,
) {
  const source = columns.flatMap((column) => column.features).find((feature) => feature.id === featureId);
  if (!source) return columns;
  const next = columns.map((column) => ({
    ...column,
    features: column.features.filter((feature) => feature.id !== featureId),
  }));
  const destination = next.find((column) => column.status === status);
  if (!destination) return columns;
  const at = Math.min(Math.max(index, 0), destination.features.length);
  destination.features.splice(at, 0, release === undefined ? { ...source, status } : { ...source, status, release });
  return next;
}
