import { cookies } from "next/headers";
import type { Metadata } from "next";

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    const jar = await cookies();
    const base = process.env.API_URL || "http://127.0.0.1:8787";
    const response = await fetch(new URL(path, base.endsWith("/") ? base : `${base}/`), {
      headers: { cookie: jar.toString() },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export function hubTitle(page: string, project?: string): Metadata {
  const title = project ? `${page}, ${project}, GeeksJA Hub` : `${page}, GeeksJA Hub`;
  return { title: { absolute: title } };
}

export async function projectTitle(id: string, page: string): Promise<Metadata> {
  const body = await readJson<{ project?: { name?: string } }>(`/api/projects/${id}`);
  return hubTitle(page, body?.project?.name || "Project");
}
