/** 301 target for the bare apex, or null when this host should stay. */
export function redirectApex(hostHeader: string | null, current: URL) {
  const host = hostHeader?.split(",")[0]?.trim().split(":")[0]?.toLowerCase();
  if (host !== "geeksja.com") return null;
  return new URL(`${current.pathname}${current.search}`, "https://www.geeksja.com").toString();
}
