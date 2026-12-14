"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FeatureMeta } from "@/components/feature-meta";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  applyBoardMove,
  featureStatusLabel,
  featureStatuses,
  type Feature,
  type FeatureStatus,
  type RoadmapColumn,
} from "@/lib/features";

const columnAccent: Record<FeatureStatus, string> = {
  backlog: "border-t-[var(--stage-backlog)]",
  planned: "border-t-[var(--stage-planned)]",
  development: "border-t-[var(--stage-development)]",
  testing: "border-t-[var(--stage-testing)]",
  ready: "border-t-[var(--stage-ready)]",
  released: "border-t-[var(--stage-released)]",
};

const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const pool = hits.length > 0 ? hits : closestCorners(args);
  const card = pool.find((hit) => !(featureStatuses as readonly string[]).includes(String(hit.id)));
  return card ? [card] : pool;
};

export function KanbanBoard({
  projectId,
  columns,
  editable,
}: {
  projectId: string;
  columns: RoadmapColumn[];
  editable: boolean;
}) {
  const [items, setItems] = useState(columns);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const active = items.flatMap((column) => column.features).find((feature) => feature.id === activeId) ?? null;

  async function commit(featureId: string, status: FeatureStatus, index: number) {
    const from = items.find((column) => column.features.some((feature) => feature.id === featureId));
    const current = from?.features.findIndex((feature) => feature.id === featureId) ?? -1;
    if (!from || (from.status === status && current === index) || busy.current) return;
    const snapshot = items;
    busy.current = true;
    setSaving(true);
    setError(null);
    setItems(applyBoardMove(items, featureId, status, index));
    try {
      const body = await api<{ columns: RoadmapColumn[] }>(`/api/projects/${projectId}/board/moves`, {
        method: "POST",
        body: JSON.stringify({ featureId, status, index }),
      });
      setItems(body.columns);
    } catch (caught) {
      setItems(snapshot);
      setError(caught instanceof Error ? caught.message : "Could not save that move.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const overId = event.over ? String(event.over.id) : null;
    if (!overId || !editable) return;
    const place = destination(items, String(event.active.id), overId);
    if (!place) return;
    void commit(String(event.active.id), place.status, place.index);
  }

  function onDragCancel() {
    setActiveId(null);
  }

  const board = (
    <div className="-mx-5 mt-8 overflow-x-auto px-5 pb-4">
      <div className="flex w-full flex-col gap-4 md:w-max md:flex-row md:items-start">
      {items.map((column) => (
        <Column
          key={column.status}
          projectId={projectId}
          column={column}
          columns={items}
          editable={editable && !saving}
          onMove={(featureId, status, index) => void commit(featureId, status, index)}
        />
      ))}
      </div>
    </div>
  );

  return (
    <div>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error} The board is back where it was.
        </p>
      ) : null}
      {saving ? <p className="mt-4 text-sm text-muted-foreground">Saving the board…</p> : null}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        {board}
        <DragOverlay>{active ? <CardFace feature={active} /> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}

function Column({
  projectId,
  column,
  columns,
  editable,
  onMove,
}: {
  projectId: string;
  column: RoadmapColumn;
  columns: RoadmapColumn[];
  editable: boolean;
  onMove: (featureId: string, status: FeatureStatus, index: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.status, disabled: !editable });
  return (
    <section
      className={`w-full shrink-0 rounded-lg border border-border border-t-4 bg-card md:w-64 ${columnAccent[column.status]} ${
        isOver ? "ring-2 ring-ring" : ""
      }`}
      aria-labelledby={`column-${column.status}`}
    >
      <header className="flex items-baseline justify-between gap-2 px-3 py-3">
        <h2 id={`column-${column.status}`} className="font-medium">
          {featureStatusLabel[column.status]}
        </h2>
        <span className="text-xs text-muted-foreground">{column.features.length}</span>
      </header>
      <ul ref={setNodeRef} className="grid min-h-16 gap-2 px-3 pb-3">
        <SortableContext items={column.features.map((feature) => feature.id)} strategy={verticalListSortingStrategy}>
          {column.features.length === 0 ? <li className="pb-2 text-sm text-muted-foreground">Nothing here.</li> : null}
          {column.features.map((feature) => (
            <li key={feature.id}>
              <SortableCard
                feature={feature}
                projectId={projectId}
                column={column}
                columns={columns}
                editable={editable}
                onMove={onMove}
              />
            </li>
          ))}
        </SortableContext>
      </ul>
    </section>
  );
}

function SortableCard({
  feature,
  projectId,
  column,
  columns,
  editable,
  onMove,
}: {
  feature: Feature;
  projectId: string;
  column: RoadmapColumn;
  columns: RoadmapColumn[];
  editable: boolean;
  onMove: (featureId: string, status: FeatureStatus, index: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: feature.id,
    disabled: !editable,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`rounded-md border border-border bg-background px-3 py-3 ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-start gap-2">
        {editable ? (
          <button
            type="button"
            className="mt-0.5 cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Drag ${feature.title}`}
            {...attributes}
            {...listeners}
          >
            <GripIcon />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <CardFace feature={feature} projectId={projectId} />
        </div>
        {editable ? (
          <MoveMenu feature={feature} column={column} columns={columns} onMove={onMove} />
        ) : null}
      </div>
    </article>
  );
}

function CardFace({ feature, projectId }: { feature: Feature; projectId?: string }) {
  const title = projectId ? (
    <Link href={`/projects/${projectId}/features/${feature.id}`} className="font-medium leading-snug hover:text-primary">
      {feature.title}
    </Link>
  ) : (
    <p className="font-medium leading-snug">{feature.title}</p>
  );
  return (
    <div>
      {title}
      <div className="mt-2">
        <FeatureMeta feature={feature} showStatus={false} />
      </div>
    </div>
  );
}

function MoveMenu({
  feature,
  column,
  columns,
  onMove,
}: {
  feature: Feature;
  column: RoadmapColumn;
  columns: RoadmapColumn[];
  onMove: (featureId: string, status: FeatureStatus, index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const index = column.features.findIndex((item) => item.id === feature.id);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (root.current?.contains(target) || menu.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = root.current?.getBoundingClientRect();
    if (!rect) return;
    const height = 280;
    const width = 192;
    const below = rect.bottom + 6;
    const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 6) : below;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    setPlace({ top, left });
    setOpen(true);
  }

  function choose(status: FeatureStatus, nextIndex: number) {
    setOpen(false);
    onMove(feature.id, status, nextIndex);
  }

  return (
    <div ref={root}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={toggle}
      >
        Move
      </Button>
      {open && place
        ? createPortal(
            <div
              ref={menu}
              id={menuId}
              role="menu"
              aria-label={`Move ${feature.title}`}
              style={{ top: place.top, left: place.left }}
              className="fixed z-30 w-48 rounded-md border border-border bg-card p-1 shadow-sm"
            >
              <MenuItem disabled={index <= 0} onClick={() => choose(column.status, index - 1)}>
                Up in {featureStatusLabel[column.status]}
              </MenuItem>
              <MenuItem disabled={index < 0 || index >= column.features.length - 1} onClick={() => choose(column.status, index + 1)}>
                Down in {featureStatusLabel[column.status]}
              </MenuItem>
              {featureStatuses
                .filter((status) => status !== column.status)
                .map((status) => (
                  <MenuItem
                    key={status}
                    onClick={() => choose(status, columns.find((item) => item.status === status)?.features.length ?? 0)}
                  >
                    To {featureStatusLabel[status]}
                  </MenuItem>
                ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function MenuItem({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-secondary disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function GripIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor">
      <circle cx="4" cy="3" r="1.1" />
      <circle cx="10" cy="3" r="1.1" />
      <circle cx="4" cy="7" r="1.1" />
      <circle cx="10" cy="7" r="1.1" />
      <circle cx="4" cy="11" r="1.1" />
      <circle cx="10" cy="11" r="1.1" />
    </svg>
  );
}

function destination(columns: RoadmapColumn[], featureId: string, overId: string) {
  const from = columns.find((column) => column.features.some((feature) => feature.id === featureId));
  if (!from) return null;
  if ((featureStatuses as readonly string[]).includes(overId)) {
    const status = overId as FeatureStatus;
    const dest = columns.find((column) => column.status === status);
    if (!dest) return null;
    return { status, index: dest.features.filter((feature) => feature.id !== featureId).length };
  }
  const to = columns.find((column) => column.features.some((feature) => feature.id === overId));
  if (!to) return null;
  const index = to.features.findIndex((feature) => feature.id === overId);
  return { status: to.status, index: index < 0 ? to.features.length : index };
}
