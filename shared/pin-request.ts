import { linkKind, type LinkKind } from "./link-kind";

export interface PinSource {
  kind: LinkKind;
  count: number;
  url: string;
  products: { url: string; title: string }[];
  perProduct: number;
  categoryCount: number;
  selection?: "auto" | "manual";
}
export const maxLinks = 100;
const source = (kind: LinkKind, count: number, url: string): PinSource => ({
  kind,
  count,
  url,
  products: [],
  perProduct: 3,
  categoryCount: 0,
  ...(kind === "category" || kind === "catalog"
    ? { selection: "auto" as const }
    : {}),
});
// Share the pins fairly. Every link gets at least one pin.
export function sourcesFromLinks(
  links: string[],
  total: number,
  kinds: Record<string, LinkKind> = {},
): PinSource[] {
  const wanted = Number.isSafeInteger(total) && total > 0 ? total : 0;
  if (!wanted) return [];
  if (!links.length) return [source("free", wanted, "")];
  const each = Math.floor(wanted / links.length),
    extra = wanted % links.length;
  return links.map((url, i) =>
    source(
      kinds[url] || linkKind(url),
      Math.max(1, each + (i < extra ? 1 : 0)),
      url,
    ),
  );
}
// Older drafts and "Make similar" open in the simple form when nothing is lost.
export function linksFromSources(sources: any[] | undefined) {
  if (!sources?.length) return null;
  const total = sources.reduce((n, s) => n + Number(s.count || 0), 0);
  const free = sources.filter((s) => s.kind === "free");
  if (free.length)
    return sources.length === 1
      ? { links: [] as string[], count: total, kinds: {} }
      : null;
  const links = sources.map((s) => String(s.url || ""));
  if (links.some((l) => !l) || new Set(links).size !== links.length)
    return null;
  const kinds: Record<string, LinkKind> = {};
  for (const s of sources) {
    const auto =
      s.selection === "auto" ||
      (!s.selection && s.kind === "catalog" && !s.products?.length);
    if (
      ["category", "catalog"].includes(s.kind) &&
      (!auto || Number(s.categoryCount || 0) > 0)
    )
      return null;
    kinds[s.url] = s.kind;
  }
  const same = sourcesFromLinks(links, total, kinds);
  return same.every((s, i) => s.count === Number(sources[i].count))
    ? { links, count: total, kinds }
    : null;
}
