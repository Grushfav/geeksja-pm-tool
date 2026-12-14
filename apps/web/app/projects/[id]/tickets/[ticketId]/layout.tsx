import type { Metadata } from "next";
import type { ReactNode } from "react";
import { hubTitle, readJson } from "@/lib/page-metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; ticketId: string }>;
}): Promise<Metadata> {
  const { id, ticketId } = await params;
  const [project, detail] = await Promise.all([
    readJson<{ project?: { name?: string } }>(`/api/projects/${id}`),
    readJson<{ ticket?: { title?: string } }>(`/api/projects/${id}/tickets/${ticketId}`),
  ]);
  return hubTitle(detail?.ticket?.title || "Ticket", project?.project?.name || "Project");
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
