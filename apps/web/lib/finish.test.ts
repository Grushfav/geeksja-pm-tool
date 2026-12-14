import { describe, expect, it } from "vitest";
import { placeOnBoard } from "./board-place";
import type { Feature, FeatureStatus, RoadmapColumn } from "./features";
import { countdownLabel, daysUntil, releaseHorizon, stageMarks } from "./overview";

function feature(id: string, status: FeatureStatus, releaseId?: string): Feature {
  return {
    id,
    projectId: "p",
    title: id,
    description: null,
    status,
    priority: "medium",
    targetDate: null,
    assigneeId: null,
    assigneeName: null,
    position: 0,
    number: 1,
    release: releaseId ? { id: releaseId, version: "1.0", name: null, status: "scheduled" } : null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function columns(cards: Feature[]): RoadmapColumn[] {
  return (["backlog", "planned", "development", "testing", "ready", "released"] as const).map((status) => ({
    status,
    features: cards.filter((card) => card.status === status),
  }));
}

describe("stage track", () => {
  it("keeps an earlier stage open while a card is still there", () => {
    const marks = stageMarks([feature("a", "backlog"), feature("b", "development")]);
    expect(marks.find((mark) => mark.status === "backlog")?.state).toBe("open");
    expect(marks.find((mark) => mark.status === "planned")?.state).toBe("done");
    expect(marks.find((mark) => mark.status === "development")?.state).toBe("current");
  });
});

describe("countdown and horizons", () => {
  it("counts days and parks undated releases in later", () => {
    expect(daysUntil("2026-12-20", "2026-12-14")).toBe(6);
    expect(countdownLabel(1)).toBe("1 day");
    expect(releaseHorizon({ status: "scheduled", releaseDate: null }, "2026-12-14")).toBe("later");
    expect(releaseHorizon({ status: "scheduled", releaseDate: "2026-12-20" }, "2026-12-14")).toBe("now");
    expect(releaseHorizon({ status: "draft", releaseDate: "2027-02-01" }, "2026-12-14")).toBe("next");
  });
});

describe("board placement", () => {
  it("moves onto another release and ignores a same-lane drop's release", () => {
    const board = columns([feature("a", "planned", "rel-a"), feature("b", "development", "rel-b")]);
    expect(placeOnBoard(board, "a", "lane:rel-b:testing")).toMatchObject({ status: "testing", releaseId: "rel-b" });
    expect(placeOnBoard(board, "a", "b")?.releaseId).toBe("rel-b");
    expect(placeOnBoard(board, "a", "lane:rel-a:development")?.releaseId).toBeUndefined();
    expect(placeOnBoard(board, "a", "lane:none:backlog")?.releaseId).toBeNull();
  });
});
