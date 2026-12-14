export type NoteFeature = {
  title: string;
  description: string | null;
};

export type NoteTicket = {
  title: string;
  type: "bug" | "feature_request" | "question";
};

type Line = { title: string; detail: string | null };

/** Draft markdown grouped as New features, Improvements, and Fixes. */
export function generateReleaseNotes(input: { features: NoteFeature[]; tickets: NoteTicket[] }) {
  const features = input.features.map((feature) => ({
    title: plain(feature.title),
    detail: blurb(feature.description),
  }));
  const improvements = input.tickets
    .filter((ticket) => ticket.type === "feature_request" || ticket.type === "question")
    .map((ticket) => ({ title: plain(ticket.title), detail: null }));
  const fixes = input.tickets
    .filter((ticket) => ticket.type === "bug")
    .map((ticket) => ({ title: plain(ticket.title), detail: null }));

  return [
    section("New features", features),
    section("Improvements", improvements),
    section("Fixes", fixes),
  ]
    .filter((block) => block.length > 0)
    .join("\n\n");
}

function section(heading: string, lines: Line[]) {
  const usable = lines.filter((line) => line.title.length > 0).sort((a, b) => a.title.localeCompare(b.title));
  if (usable.length === 0) return "";
  const bullets = usable.map((line) => (line.detail ? `- **${line.title}** — ${line.detail}` : `- **${line.title}**`));
  return [`## ${heading}`, "", ...bullets].join("\n");
}

function plain(value: string) {
  return value.replace(/[*_`[\]]/g, "").replace(/\s+/g, " ").trim();
}

function blurb(description: string | null) {
  if (!description) return null;
  const flat = plain(description);
  if (!flat) return null;
  const sentence = flat.split(/(?<=\.)\s/)[0] ?? flat;
  if (sentence.length <= 160) return sentence;
  return `${sentence.slice(0, 157)}…`;
}
