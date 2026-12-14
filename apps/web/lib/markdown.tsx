import type { ReactNode } from "react";

type Block =
  | { type: "h"; level: number; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] };

export function Markdown({ source }: { source: string }) {
  const blocks = parseBlocks(source);
  if (blocks.length === 0) return null;
  return (
    <div className="grid gap-3 text-sm leading-relaxed">
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

function renderBlock(block: Block, index: number) {
  if (block.type === "h") {
    const className =
      block.level === 1
        ? "font-display text-[30px] font-bold leading-tight tracking-tight"
        : block.level === 2
          ? "mt-2 font-display text-[22px] font-bold leading-tight"
          : "mt-1 font-medium";
    if (block.level === 1) return <h2 key={index} className={className}>{inline(block.text, index)}</h2>;
    if (block.level === 2) return <h3 key={index} className={className}>{inline(block.text, index)}</h3>;
    return <h4 key={index} className={className}>{inline(block.text, index)}</h4>;
  }
  if (block.type === "ul") {
    return (
      <ul key={index} className="grid list-disc gap-1 pl-5">
        {block.items.map((item, itemIndex) => (
          <li key={itemIndex}>{inline(item, `${index}-${itemIndex}`)}</li>
        ))}
      </ul>
    );
  }
  return <p key={index}>{inline(block.text, index)}</p>;
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: "p", text: paragraph.join(" ") });
    paragraph = [];
  };
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push({ type: "ul", items: list });
    list = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    const item = /^[-*]\s+(.+)$/.exec(trimmed);
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: "h", level: heading[1].length, text: heading[2] });
      continue;
    }
    if (item) {
      flushParagraph();
      list.push(item[1]);
      continue;
    }
    flushList();
    paragraph.push(trimmed);
  }
  flushParagraph();
  flushList();
  return blocks;
}

function inline(text: string, keyPrefix: string | number) {
  const nodes: ReactNode[] = [];
  let rest = text;
  let count = 0;
  while (rest.length > 0) {
    const marks = [rest.indexOf("`"), rest.indexOf("**"), rest.indexOf("["), indexOfEmphasis(rest)].filter(
      (index) => index >= 0,
    );
    const next = marks.length === 0 ? -1 : Math.min(...marks);
    if (next === -1) {
      nodes.push(rest);
      break;
    }
    if (next > 0) nodes.push(rest.slice(0, next));
    rest = rest.slice(next);
    const key = `${keyPrefix}-${count}`;
    count += 1;
    if (rest.startsWith("`")) {
      const end = rest.indexOf("`", 1);
      if (end < 0) {
        nodes.push(rest);
        break;
      }
      nodes.push(
        <code key={key} className="rounded bg-secondary px-1 py-0.5 text-[0.85em]">
          {rest.slice(1, end)}
        </code>,
      );
      rest = rest.slice(end + 1);
      continue;
    }
    if (rest.startsWith("**")) {
      const end = rest.indexOf("**", 2);
      if (end < 0) {
        nodes.push(rest);
        break;
      }
      nodes.push(<strong key={key}>{rest.slice(2, end)}</strong>);
      rest = rest.slice(end + 2);
      continue;
    }
    if (rest.startsWith("[")) {
      const match = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
      const href = match ? safeHref(match[2]) : null;
      if (match && href) {
        nodes.push(
          <a key={key} href={href} className="text-primary underline" rel="noreferrer" target="_blank">
            {match[1]}
          </a>,
        );
        rest = rest.slice(match[0].length);
        continue;
      }
      nodes.push("[");
      rest = rest.slice(1);
      continue;
    }
    const end = rest.indexOf("*", 1);
    if (end < 0) {
      nodes.push(rest);
      break;
    }
    nodes.push(<em key={key}>{rest.slice(1, end)}</em>);
    rest = rest.slice(end + 1);
  }
  return nodes;
}

function indexOfEmphasis(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== "*") continue;
    if (value[index + 1] === "*") {
      index += 1;
      continue;
    }
    return index;
  }
  return -1;
}

function safeHref(value: string) {
  if (value.startsWith("https://") || value.startsWith("http://") || value.startsWith("mailto:")) {
    if (value.toLowerCase().includes("javascript:")) return null;
    return value;
  }
  return null;
}
