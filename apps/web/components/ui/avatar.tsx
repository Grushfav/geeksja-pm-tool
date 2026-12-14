import { cn } from "@/lib/utils";

const palette = ["#FF9C85", "#C9C5FF", "#3DD6A3", "#9FB4FF", "#FFB627", "#FF6B4A", "#7ED0FF", "#F2A2FF"];

export function personColor(name: string) {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  return palette[hash % palette.length] ?? palette[0];
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0] ?? "";
  if (parts.length === 1) return first.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? "";
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}

const sizeClass = {
  28: "size-7 text-[11px]",
  32: "size-8 text-[12px]",
  36: "size-9 text-[12px]",
  40: "size-10 text-[13px]",
  48: "size-12 text-[15px]",
} as const;

export function Avatar({
  name,
  size = 36,
  className,
}: {
  name: string;
  size?: keyof typeof sizeClass;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center rounded-full font-bold text-on-fill", sizeClass[size], className)}
      style={{ backgroundColor: personColor(name) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
