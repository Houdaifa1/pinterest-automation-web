export type LinkKind = "free" | "product" | "category" | "catalog";

// People paste addresses in every shape. Make them complete and safe to read.
export function tidyLink(raw: string) {
  const text = raw.trim().replace(/^<|>$/g, "");
  if (!text) return "";
  if (/^http:\/\//i.test(text)) return "https://" + text.slice(7);
  if (/^https:\/\//i.test(text)) return text;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(text)
    ? "https://" + text
    : text;
}
// A line can hold a name and a link. Use the link, and show a line without one.
export function splitLinks(raw: string) {
  const found = raw.split("\n").flatMap((line) => {
    const links = line
      .split(/[\s,]+/)
      .map(tidyLink)
      .filter(validLink);
    return links.length ? links : [line.trim()];
  });
  return [...new Set(found.filter(Boolean))];
}
export function validLink(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && /\.[a-z]{2,}$/i.test(u.hostname);
  } catch {
    return false;
  }
}
// A good first guess of what a link shows. The member can always change it.
export function linkKind(raw: string): LinkKind {
  const link = tidyLink(raw);
  if (!link) return "free";
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return "product";
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, ""),
    path = u.pathname.toLowerCase().replace(/\/+$/, "");
  if (/(^|\.)etsy\.com$/.test(host)) {
    if (/\/listing\//.test(path)) return "product";
    if (/\/shop\/[^/]+$/.test(path))
      return u.searchParams.has("section_id") ? "category" : "catalog";
  }
  if (/(^|\.)teacherspayteachers\.com$/.test(host)) {
    if (/\/store\//.test(path))
      return /\/category/.test(path) ? "category" : "catalog";
    return "product";
  }
  if (!path) return "catalog";
  if (/\/(products?|p|l|listing|item|recipe|dp)\/[^/]+/.test(path))
    return "product";
  if (/\/(shop|store|collections\/all|products|patterns|recipes)$/.test(path))
    return "catalog";
  if (
    /\/(category|categories|collections|product-category|recipe-category|tag|topics)(\/|$)/.test(
      path,
    )
  )
    return "category";
  return "product";
}
