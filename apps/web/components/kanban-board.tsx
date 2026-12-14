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
import { useRef, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { laneOf, placeOnBoard } from "@/lib/board-place";
import {
  applyBoardMove,
  featurePriorityLabel,
  featureStatusLabel,
  featureStatuses,
  type Feature,
  type FeatureRelease,
  type FeatureStatus,
  type RoadmapColumn,
} from "@/lib/features";
import { featureCode } from "@/lib/tickets";
import { cn } from "@/lib/utils";

const headerTone: Record<FeatureStatus, string> = {
  backlog: "bg-muted text-foreground",
  planned: "bg-lilac text-on-fill",
  development: "bg-primary text-primary-foreground",
  testing: "bg-mango text-on-fill",
  ready: "bg-mint text-on-fill",
  released: "bg-foreground text-background",
};

const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const pool = hits.length > 0 ? hits : closestCorners(args);
  const card = pool.find((hit) => !String(hit.id).startsWith("lane:"));
  return card ? [card] : pool;
};

type Lane = { id: string; title: string; hint: string; rank: number };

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
  const [announcement, setAnnouncement] = useState("");
  const [group, setGroup] = useState<"release" | "stage" | "person">("release");
  const [closedLanes, setClosedLanes] = useState<string[]>([]);
  const [phoneStage, setPhoneStage] = useState<FeatureStatus>("development");
  const busy = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const active = items.flatMap((column) => column.features).find((feature) => feature.id === activeId) ?? null;
  const lanes = releaseLanes(items);

  async function commit(featureId: string, status: FeatureStatus, index: number, releaseId?: string | null) {
    const from = items.find((column) => column.features.some((feature) => feature.id === featureId));
    const card = from?.features.find((feature) => feature.id === featureId);
    const current = from?.features.findIndex((feature) => feature.id === featureId) ?? -1;
    const sameRelease = releaseId === undefined || (releaseId ?? "none") === (card ? laneOf(card) : "none");
    if (!from || !card || (from.status === status && current === index && sameRelease) || busy.current) return;
    const snapshot = items;
    const release = releaseFor(items, releaseId);
    busy.current = true;
    setSaving(true);
    setError(null);
    setItems(applyBoardMove(items, featureId, status, index, release));
    try {
      const body = await api<{ columns: RoadmapColumn[] }>(`/api/projects/${projectId}/board/moves`, {
        method: "POST",
        body: JSON.stringify({ featureId, status, index, ...(releaseId !== undefined ? { releaseId } : {}) }),
      });
      setItems(body.columns);
      const where = releaseId === undefined ? "" : releaseId === null ? " and took it off a release" : ` on ${release && typeof release === "object" ? release.version : "that release"}`;
      setAnnouncement(`Moved ${card.title} to ${featureStatusLabel[status]}${where}.`);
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
    const place = placeOnBoard(items, String(event.active.id), overId);
    if (!place) return;
    void commit(String(event.active.id), place.status, place.index, place.releaseId);
  }

  return (
    <div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error} The board is back where it was.
        </p>
      ) : null}
      {saving ? <p className="mt-4 text-sm text-muted-foreground">Saving the board…</p> : null}
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Group the board">
        {(
          [
            ["release", "By release"],
            ["stage", "By stage"],
            ["person", "By person"],
          ] as const
        ).map(([value, label]) => (
          <Button key={value} type="button" size="sm" variant={group === value ? "default" : "outline"} aria-pressed={group === value} onClick={() => setGroup(value)}>
            {label}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-ink-3">Arrow keys move the focused card between stages. Shift and the up or down arrow moves it between releases.</p>
      <div className="mt-3 flex gap-2 overflow-x-auto md:hidden" role="tablist" aria-label="Stages">
        {featureStatuses
          .filter((status) => status !== "backlog" && status !== "released")
          .map((status) => (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={phoneStage === status}
              className={cn("h-11 shrink-0 rounded-full px-4 text-[14px] font-bold", phoneStage === status ? "bg-foreground text-background" : "bg-card")}
              onClick={() => setPhoneStage(status)}
            >
              {featureStatusLabel[status]}
            </button>
          ))}
      </div>
      <DndContext
        accessibility={{
          announcements: {
            onDragStart({ active }) {
              const title = items.flatMap((column) => column.features).find((feature) => feature.id === String(active.id))?.title ?? "Card";
              return `Picked up ${title}.`;
            },
            onDragOver({ over }) {
              return over ? `Over ${String(over.id)}.` : "";
            },
            onDragEnd({ active }) {
              const title = items.flatMap((column) => column.features).find((feature) => feature.id === String(active.id))?.title ?? "Card";
              return `Dropped ${title}.`;
            },
            onDragCancel() {
              return "Move cancelled.";
            },
          },
        }}
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="mt-6 grid gap-8">
          {(group === "stage" ? [{ id: "all", title: "All features", hint: "Every release", rank: 0 }] : group === "person" ? [] : lanes).map((lane) => {
            const closed = closedLanes.includes(lane.id);
            return (
            <section key={lane.id} aria-label={lane.title}>
              {group === "release" ? (
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-[20px] font-bold">{lane.title}</h2>
                  <span className="text-[14px] text-ink-3">{lane.hint}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-expanded={!closed}
                    onClick={() =>
                      setClosedLanes((current) => (current.includes(lane.id) ? current.filter((id) => id !== lane.id) : [...current, lane.id]))
                    }
                  >
                    {closed ? "Show" : "Hide"}
                  </Button>
                </div>
              ) : null}
              {closed ? null : (
              <div className="-mx-3 mt-3 flex flex-col gap-4 px-3 md:flex-row md:overflow-x-auto md:pb-2">
                {featureStatuses.map((status) => (
                  <Column
                    key={status}
                    projectId={projectId}
                    status={status}
                    laneId={lane.id}
                    phoneStage={phoneStage}
                    column={items.find((column) => column.status === status) ?? { status, features: [] }}
                    columns={items}
                    editable={editable && !saving}
                    onMove={(featureId, nextStatus, index, releaseId) => void commit(featureId, nextStatus, index, releaseId)}
                  />
                ))}
              </div>
              )}
            </section>
            );
          })}
          {group === "person" ? (
            <PersonColumns projectId={projectId} columns={items} editable={editable && !saving} onMove={(featureId, status, index) => void commit(featureId, status, index)} />
          ) : null}
        </div>
        <DragOverlay>{active ? <CardFace feature={active} dragging /> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}

function Column({
  projectId,
  status,
  laneId,
  phoneStage,
  column,
  columns,
  editable,
  onMove,
}: {
  projectId: string;
  status: FeatureStatus;
  laneId: string;
  phoneStage: FeatureStatus;
  column: RoadmapColumn;
  columns: RoadmapColumn[];
  editable: boolean;
  onMove: (featureId: string, status: FeatureStatus, index: number, releaseId?: string | null) => void;
}) {
  const features = laneId === "all" ? column.features : column.features.filter((feature) => laneOf(feature) === laneId);
  const rail = status === "backlog" || status === "released";
  const { setNodeRef, isOver } = useDroppable({ id: `lane:${laneId}:${status}`, disabled: !editable });
  const list = (
    <>
      <header className={cn("sticky top-16 z-20 flex h-14 items-center gap-2 rounded-[20px] px-4", headerTone[status])}>
        <h3 className="font-display text-[18px] font-bold">{featureStatusLabel[status]}</h3>
        <span className="text-[15px] font-bold opacity-80">{features.length}</span>
      </header>
      <ul
        ref={setNodeRef}
        className={cn(
          "mt-2 grid min-h-24 gap-2 rounded-[22px] bg-muted/70 p-2",
          isOver && "ring-2 ring-foreground ring-dashed",
        )}
      >
        <SortableContext items={features.map((feature) => feature.id)} strategy={verticalListSortingStrategy}>
          {features.length === 0 ? <li className="grid h-20 place-items-center text-[14px] text-ink-3">Nothing here</li> : null}
          {features.map((feature) => (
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
    </>
  );
  if (rail) {
    return (
      <div className="w-full shrink-0 md:w-56">
        <details className="rounded-[22px] bg-muted/70 p-2">
          <summary className="flex h-12 cursor-pointer items-center px-2 text-[15px] font-bold">
            {features.length === 0 ? `Show ${featureStatusLabel[status]}` : `${featureStatusLabel[status]} (${features.length})`}
          </summary>
          {list}
        </details>
      </div>
    );
  }
  return <div className={cn("w-full shrink-0 md:w-64", status !== phoneStage && "max-md:hidden")}>{list}</div>;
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
  onMove: (featureId: string, status: FeatureStatus, index: number, releaseId?: string | null) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: feature.id,
    disabled: !editable,
  });
  return (
    <article
      ref={setNodeRef}
      data-feature={feature.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "rounded-[20px] bg-card p-4 transition-shadow hover:shadow-lift",
        isDragging && "opacity-40",
      )}
    >
      <CardFace
        feature={feature}
        projectId={projectId}
        leading={
          editable ? (
            <button
              type="button"
              className="-ml-1 cursor-grab touch-none rounded-full p-2 text-ink-3 hover:bg-muted"
              aria-label={`Drag ${feature.title}. Arrow keys change stage. Shift and up or down changes release.`}
              aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowUp Shift+ArrowDown"
              {...attributes}
              {...listeners}
              onKeyDown={(event) => {
                const at = featureStatuses.indexOf(feature.status);
                if (event.key === "ArrowRight" && at < featureStatuses.length - 1) {
                  event.preventDefault();
                  const next = featureStatuses[at + 1];
                  if (next) onMove(feature.id, next, endIndex(columns, next, feature.id));
                } else if (event.key === "ArrowLeft" && at > 0) {
                  event.preventDefault();
                  const next = featureStatuses[at - 1];
                  if (next) onMove(feature.id, next, endIndex(columns, next, feature.id));
                } else if (event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                  const lanes = releaseLanes(columns);
                  const index = lanes.findIndex((lane) => lane.id === laneOf(feature));
                  const next = lanes[index + (event.key === "ArrowDown" ? 1 : -1)];
                  if (!next) return;
                  event.preventDefault();
                  onMove(feature.id, feature.status, 0, next.id === "none" ? null : next.id);
                }
              }}
            >
              <GripIcon />
            </button>
          ) : null
        }
        trailing={editable ? <MoveMenu feature={feature} column={column} columns={columns} onMove={onMove} /> : null}
      />
    </article>
  );
}

function CardFace({
  feature,
  projectId,
  dragging = false,
  leading,
  trailing,
}: {
  feature: Feature;
  projectId?: string;
  dragging?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const title = projectId ? (
    <Link href={`/projects/${projectId}/features/${feature.id}`} className="hover:text-primary">
      {feature.title}
    </Link>
  ) : (
    feature.title
  );
  return (
    <div className={cn(dragging && "rounded-[20px] bg-card p-4 shadow-lift motion-safe:-rotate-2")}>
      <div className="flex items-center gap-1">
        {leading}
        <Badge tone={feature.priority} className="ml-auto h-6 px-2 text-[11px]">
          {featurePriorityLabel[feature.priority]}
        </Badge>
        {trailing}
      </div>
      <p className="mt-2 text-[12px] font-bold text-primary">{featureCode(feature.number)}</p>
      <h3 className="font-display text-[18px] leading-[1.15] font-bold">{title}</h3>
      <div className="mt-3 flex items-center justify-end text-[13px] text-ink-3">
        {feature.assigneeName ? <Avatar name={feature.assigneeName} size={28} /> : <span>Unassigned</span>}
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
  onMove: (featureId: string, status: FeatureStatus, index: number, releaseId?: string | null) => void;
}) {
  const mates = column.features.filter((item) => laneOf(item) === laneOf(feature));
  const at = mates.findIndex((item) => item.id === feature.id);

  function step(direction: -1 | 1) {
    const index = stepIndex(column, feature, direction);
    if (index === null) return;
    onMove(feature.id, column.status, index);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 px-0" aria-label={`Move ${feature.title}`}>
          <DotsIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <p className="px-3 py-1 text-[13px] font-semibold text-ink-3">Move to</p>
        <DropdownMenuItem disabled={at <= 0} onSelect={() => step(-1)}>
          Up in {featureStatusLabel[column.status]}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={at < 0 || at >= mates.length - 1} onSelect={() => step(1)}>
          Down in {featureStatusLabel[column.status]}
        </DropdownMenuItem>
        {featureStatuses
          .filter((status) => status !== column.status)
          .map((status) => (
            <DropdownMenuItem
              key={status}
              onSelect={() => onMove(feature.id, status, endIndex(columns, status, feature.id))}
            >
              {featureStatusLabel[status]}
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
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

function DotsIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

function releaseLanes(columns: RoadmapColumn[]): Lane[] {
  const features = columns.flatMap((column) => column.features);
  const lanes = new Map<string, Lane>();
  for (const feature of features) {
    const id = laneOf(feature);
    if (lanes.has(id)) continue;
    const release = feature.release;
    lanes.set(id, {
      id,
      title: release ? `${release.version}${release.name ? ` ${release.name}` : ""}` : "Not scheduled",
      hint: release ? (release.status === "released" ? "Released" : "In progress") : "No release yet",
      rank: id === "none" ? 2 : release?.status === "released" ? 1 : 0,
    });
  }
  if (lanes.size === 0) {
    return [{ id: "none", title: "Not scheduled", hint: "No release yet", rank: 2 }];
  }
  return [...lanes.values()].sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
}

function endIndex(columns: RoadmapColumn[], status: FeatureStatus, featureId: string) {
  const dest = columns.find((column) => column.status === status);
  return dest?.features.filter((item) => item.id !== featureId).length ?? 0;
}

function stepIndex(column: RoadmapColumn, feature: Feature, direction: -1 | 1) {
  const mates = column.features.filter((item) => laneOf(item) === laneOf(feature));
  const at = mates.findIndex((item) => item.id === feature.id);
  const neighbor = mates[at + direction];
  if (!neighbor) return null;
  const without = column.features.filter((item) => item.id !== feature.id);
  const neighborAt = without.findIndex((item) => item.id === neighbor.id);
  if (neighborAt < 0) return null;
  return direction < 0 ? neighborAt : neighborAt + 1;
}

function releaseFor(columns: RoadmapColumn[], releaseId?: string | null): FeatureRelease | null | undefined {
  if (releaseId === undefined) return undefined;
  if (releaseId === null) return null;
  return columns.flatMap((column) => column.features).find((feature) => feature.release?.id === releaseId)?.release ?? {
    id: releaseId,
    version: "Release",
    name: null,
    status: "scheduled",
  };
}

function PersonColumns({
  projectId,
  columns,
  editable,
  onMove,
}: {
  projectId: string;
  columns: RoadmapColumn[];
  editable: boolean;
  onMove: (featureId: string, status: FeatureStatus, index: number) => void;
}) {
  const people = new Map<string, Feature[]>();
  for (const feature of columns.flatMap((column) => column.features)) {
    const key = feature.assigneeName ?? "Unassigned";
    people.set(key, [...(people.get(key) ?? []), feature]);
  }
  if (people.size === 0) people.set("Unassigned", []);
  return (
    <div className="flex flex-col gap-4 md:flex-row md:overflow-x-auto">
      {[...people.entries()].map(([name, cards]) => (
        <section key={name} aria-label={name} className="w-full shrink-0 md:w-72">
          <h2 className="font-display sticky top-16 z-20 flex h-14 items-center rounded-[20px] bg-card px-4 text-[18px] font-bold">
            {name}
            <span className="ml-2 text-[15px] text-ink-3">{cards.length}</span>
          </h2>
          <ul className="mt-2 grid gap-2">
            {cards.length === 0 ? <li className="text-[14px] text-ink-3">Nothing here</li> : null}
            {cards.map((feature) => (
              <li key={feature.id} className="rounded-[20px] bg-muted p-3">
                <CardFace feature={feature} projectId={projectId} />
                {editable ? (
                  <MoveMenu
                    feature={feature}
                    column={columns.find((column) => column.status === feature.status) ?? { status: feature.status, features: [feature] }}
                    columns={columns}
                    onMove={onMove}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
