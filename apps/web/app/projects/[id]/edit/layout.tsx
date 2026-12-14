import type { Metadata } from "next";
import type { ReactNode } from "react";
import { projectTitle } from "@/lib/page-metadata";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return projectTitle(id, "Edit project");
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
