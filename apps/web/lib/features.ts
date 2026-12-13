export const featureStatuses = ["backlog", "planned", "development", "testing", "ready", "released"] as const;
export const featurePriorities = ["low", "medium", "high", "urgent"] as const;

export type FeatureStatus = (typeof featureStatuses)[number];
export type FeaturePriority = (typeof featurePriorities)[number];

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
