export const releaseStatuses = ["draft", "scheduled", "released"] as const;
export type ReleaseStatus = (typeof releaseStatuses)[number];

export type Release = {
  id: string;
  projectId: string;
  version: string;
  name: string | null;
  releaseDate: string | null;
  status: ReleaseStatus;
  notes: string;
  releasedAt: string | null;
  authorId: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  featureIds?: string[];
  ticketIds?: string[];
  projectName?: string;
  visibility?: "internal" | "shared";
};

export type ReleaseFeature = {
  id: string;
  title: string;
  status: string;
  description: string | null;
};

export type ReleaseTicket = {
  id: string;
  title: string;
  type: string;
  status: string;
};

export const releaseStatusLabel: Record<ReleaseStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  released: "Released",
};

export function notesPreview(notes: string) {
  const plain = notes
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 180) return plain;
  return `${plain.slice(0, 177)}…`;
}
