import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  featurePriorityLabel,
  featureStatusLabel,
  formatDay,
  isPastTarget,
  type Feature,
} from "@/lib/features";

export function FeatureMeta({ feature, showStatus = true }: { feature: Feature; showStatus?: boolean }) {
  const overdue = feature.targetDate ? isPastTarget(feature.targetDate, feature.status) : false;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {showStatus ? <Badge tone={feature.status}>{featureStatusLabel[feature.status]}</Badge> : null}
      <Badge tone={feature.priority}>{featurePriorityLabel[feature.priority]}</Badge>
      {feature.targetDate ? (
        <span className={overdue ? "text-destructive" : undefined}>
          {overdue ? "Past target" : "Target"} {formatDay(feature.targetDate)}
        </span>
      ) : null}
      <span>{feature.assigneeName ?? "Unassigned"}</span>
      {feature.release ? (
        <Link
          href={`/projects/${feature.projectId}/releases/${feature.release.id}`}
          className="font-medium text-foreground hover:text-primary"
        >
          {feature.release.status === "released" && showStatus
            ? `Shipped in ${feature.release.version}`
            : feature.release.version}
        </Link>
      ) : null}
    </div>
  );
}
