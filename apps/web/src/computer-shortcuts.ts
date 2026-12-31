export const key = "vaenyx.browser-computers.v1";
export type Shortcut = { origin: string; name: string };

// Only save root HTTPS addresses like those displayed in Phone Access.
// Never open a stored handover, secret, file path or arbitrary web URL.
export function address(raw: string) {
  const match =
    /^https:\/\/([a-z0-9-]{1,63})\.([a-z0-9-]{1,63})\.ts\.net(?::(443|10000))?\/?$/i.exec(
      raw.trim(),
    );
  if (!match || match.slice(1, 3).some((x) => /^-|-$/.test(x))) return "";
  return new URL(raw.trim()).origin;
}
export function read(): Shortcut[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>([location.origin]);
    return data.flatMap((item) => {
      const origin =
        typeof item?.origin === "string" ? address(item.origin) : "";
      if (!origin || seen.has(origin) || typeof item.name !== "string")
        return [];
      seen.add(origin);
      return [{ origin, name: item.name.slice(0, 48) }];
    });
  } catch {
    return [];
  }
}
export function short(origin: string) {
  const url = new URL(origin);
  return url.hostname.endsWith(".ts.net")
    ? url.hostname.split(".")[0] || url.host
    : url.host;
}
