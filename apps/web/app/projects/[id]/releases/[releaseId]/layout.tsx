import type { Metadata } from "next";
import type { ReactNode } from "react";
import { hubTitle, readJson } from "@/lib/page-metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; releaseId: string }>;
}): Promise<Metadata> {
  const { id, releaseId } = await params;
  const [project, detail] = await Promise.all([
    readJson<{ project?: { name?: string } }>(`/api/projects/${id}`),
    readJson<{ release?: { version?: string; name?: string | null } }>(`/api/projects/${id}/releases/${releaseId}`),
  ]);
  const version = detail?.release?.version;
  const name = detail?.release?.name;
  const page = version ? (name ? `${version} ${name}` : version) : "Release";
  return hubTitle(page, project?.project?.name || "Project");
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
