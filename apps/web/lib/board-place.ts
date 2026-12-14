import { featureStatuses, type Feature, type FeatureStatus, type RoadmapColumn } from "./features";

export function laneOf(feature: Feature) {
  return feature.release?.id ?? "none";
}

/** Where a drag should land. A different release lane changes releaseId; the same lane leaves it alone. */
export function placeOnBoard(columns: RoadmapColumn[], featureId: string, overId: string) {
  const from = columns.find((column) => column.features.some((feature) => feature.id === featureId));
  const feature = from?.features.find((item) => item.id === featureId);
  if (!from || !feature) return null;
  const lane = laneOf(feature);

  if (overId.startsWith("person:")) return null;

  if (overId.startsWith("lane:")) {
    const rest = overId.slice("lane:".length);
    const split = rest.lastIndexOf(":");
    const targetLane = rest.slice(0, split);
    const status = rest.slice(split + 1);
    if (!(featureStatuses as readonly string[]).includes(status)) return null;
    const same = targetLane === lane || targetLane === "all";
    return {
      status: status as FeatureStatus,
      index: endIndex(columns, status as FeatureStatus, featureId),
      releaseId: same ? undefined : targetLane === "none" ? null : targetLane,
    };
  }

  const to = columns.find((column) => column.features.some((item) => item.id === overId));
  const target = to?.features.find((item) => item.id === overId);
  if (!to || !target) return null;
  const without = to.features.filter((item) => item.id !== featureId);
  const index = without.findIndex((item) => item.id === overId);
  const same = laneOf(target) === lane;
  return {
    status: to.status,
    index: index < 0 ? without.length : index,
    releaseId: same ? undefined : target.release?.id ?? null,
  };
}

function endIndex(columns: RoadmapColumn[], status: FeatureStatus, featureId: string) {
  const dest = columns.find((column) => column.status === status);
  return dest?.features.filter((item) => item.id !== featureId).length ?? 0;
}
