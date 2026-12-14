"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

const KEY = "geeksja:release-publish-queue";
const WINDOW_MS = 60_000;
type PendingPublish = { projectId: string; releaseId: string; label: string; expiresAt: number };

function readQueue(): PendingPublish[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is PendingPublish => Boolean(item && typeof item.projectId === "string" && typeof item.releaseId === "string" && typeof item.expiresAt === "number")) : [];
  } catch { return []; }
}

export function queueReleasePublish(item: Omit<PendingPublish, "expiresAt">) {
  const next = [...readQueue().filter((entry) => entry.releaseId !== item.releaseId), { ...item, expiresAt: Date.now() + WINDOW_MS }];
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("geeksja:publish-queue"));
}

export function ReleasePublishQueue() {
  const [queue, setQueue] = useState<PendingPublish[]>([]);
  const [now, setNow] = useState(Date.now());
  const busy = useRef(new Set<string>());

  useEffect(() => {
    const refresh = () => setQueue(readQueue());
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("geeksja:publish-queue", refresh);
    const timer = window.setInterval(() => { setNow(Date.now()); refresh(); }, 1000);
    return () => { window.clearInterval(timer); window.removeEventListener("storage", refresh); window.removeEventListener("geeksja:publish-queue", refresh); };
  }, []);

  useEffect(() => {
    const due = queue.filter((item) => item.expiresAt <= now && !busy.current.has(item.releaseId));
    if (!due.length) return;
    void Promise.all(due.map(async (item) => {
      busy.current.add(item.releaseId);
      try {
        await api(`/api/projects/${item.projectId}/releases/${item.releaseId}`, { method: "PATCH", body: JSON.stringify({ status: "released" }) });
      } catch { busy.current.delete(item.releaseId); return; }
      localStorage.setItem(KEY, JSON.stringify(readQueue().filter((entry) => entry.releaseId !== item.releaseId)));
      window.dispatchEvent(new Event("geeksja:publish-queue"));
      busy.current.delete(item.releaseId);
    }));
  }, [now, queue]);

  async function undo(item: PendingPublish) {
    await api(`/api/projects/${item.projectId}/releases/${item.releaseId}`, { method: "PATCH", body: JSON.stringify({ status: "draft" }) });
    localStorage.setItem(KEY, JSON.stringify(readQueue().filter((entry) => entry.releaseId !== item.releaseId)));
    window.dispatchEvent(new Event("geeksja:publish-queue"));
  }

  if (!queue.length) return null;
  return <aside aria-live="polite" aria-label="Pending release publications" className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl items-center justify-between gap-4 rounded-2xl bg-foreground px-4 py-3 text-background shadow-pop lg:bottom-5"><p className="min-w-0 text-sm"><strong>{queue[0].label}</strong> publishes in {Math.max(0, Math.ceil((queue[0].expiresAt - now) / 1000))}s.</p><Button type="button" variant="cta" size="40" onClick={() => void undo(queue[0])}>Undo</Button></aside>;
}
