import type { Metadata } from "next";
import type { ReactNode } from "react";
import { hubTitle, readJson } from "@/lib/page-metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; featureId: string }>;
}): Promise<Metadata> {
  const { id, featureId } = await params;
  const [project, detail] = await Promise.all([
    readJson<{ project?: { name?: string } }>(`/api/projects/${id}`),
    readJson<{ feature?: { title?: string } }>(`/api/projects/${id}/features/${featureId}`),
  ]);
  return hubTitle(detail?.feature?.title || "Feature", project?.project?.name || "Project");
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
