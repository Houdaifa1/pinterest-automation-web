import { pinWorkflow } from "./pin-workflow";
import { orderInstructions } from "./pin-order";
import { chooseGuides, guides } from "./pin-creative-direction";
import { z } from "zod";
import { PublicError } from "./security";

export function publicURL(raw: string) {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new PublicError("url", "Enter a complete public https:// address.");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !u.hostname.includes(".") ||
    /(^|\.)(localhost|local|internal|test|invalid)$/.test(u.hostname) ||
    /[^a-z0-9.-]/i.test(u.hostname) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)
  )
    throw new PublicError(
      "url",
      "Use a public website address starting with https://.",
    );
  u.hash = "";
  return u.href;
}
const amount = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const sourceSchema = z.object({
  kind: z.enum(["free", "product", "category", "catalog"]),
  selection: z.enum(["auto", "manual"]).optional(),
  count: amount.default(5),
  url: z.string().max(2048).default(""),
  products: z
    .array(
      z.object({
        url: z.string().max(2048),
        title: z.string().trim().max(200).default(""),
      }),
    )
    .max(500)
    .default([]),
  perProduct: amount.default(3),
  categoryCount: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .default(0),
});
export type Source = z.infer<typeof sourceSchema>;
export type Destination = {
  kind: string;
  count: number;
  url: string;
  title?: string;
  auto?: boolean;
  scope?: "category" | "catalog";
};
export function planSources(raw: unknown) {
  const sources = z.array(sourceSchema).min(1).max(100).parse(raw);
  const destinations: Destination[] = [];
  for (const s of sources) {
    if (s.kind === "free") {
      s.url = "";
      s.products = [];
      destinations.push({ kind: "no link", count: s.count, url: "" });
      continue;
    }
    s.url = publicURL(s.url);
    if (s.kind === "product") {
      s.products = [];
      destinations.push({ kind: "exact product", count: s.count, url: s.url });
      continue;
    }
    const automatic =
      s.selection === "auto" ||
      (!s.selection && s.kind === "catalog" && !s.products.length);
    if (automatic) s.products = [];
    const seen = new Set<string>();
    s.products = s.products
      .map((p) => ({ ...p, url: publicURL(p.url) }))
      .filter((p) => {
        if (seen.has(p.url)) return false;
        seen.add(p.url);
        return true;
      });
    if (automatic) s.selection = "auto";
    else delete s.selection;
    if (automatic) {
      s.products = [];
      destinations.push({
        kind: "research-selected products",
        count: s.count,
        url: s.url,
        auto: true,
        scope: s.kind,
        title: "Choose products during research",
      });
    } else {
      if (s.kind === "catalog" && !s.products.length)
        throw new PublicError(
          "products",
          "Select products, add their links, or choose automatic selection.",
        );
      if (s.kind === "category" && !s.products.length && !s.categoryCount)
        throw new PublicError(
          "products",
          "Choose products, overview pins, or automatic selection.",
        );
      for (const p of s.products)
        destinations.push({
          kind: "category product",
          count: s.perProduct,
          url: p.url,
          title: p.title,
        });
    }
    if (s.categoryCount)
      destinations.push({
        kind: s.kind === "catalog" ? "store overview" : "category overview",
        count: s.categoryCount,
        url: s.url,
      });
  }
  const total = destinations.reduce((n, d) => n + d.count, 0);
  if (!Number.isSafeInteger(total) || total < 1)
    throw new PublicError(
      "amount",
      "Choose a positive whole pin amount within the supported number range.",
    );
  return { version: 2, sources, destinations, total };
}
export const researchPromptRevision = "2026-12-24.2";

// Requests saved before the mixed builder used "lines". They get the same prompt.
export function destinationsOf(snapshot: any): Destination[] {
  if (snapshot.batch.destinations) return snapshot.batch.destinations;
  return (snapshot.batch.lines || []).map((line: any): Destination => {
    if (line.kind === "free")
      return { kind: "no link", count: line.count, url: "" };
    if (line.kind === "link")
      return { kind: "exact product", count: line.count, url: line.url };
    return {
      kind: "research-selected products",
      count:
        line.count *
        (line.perRound || Number(snapshot.account.pinsPerProduct) || 6),
      url: line.url || snapshot.account.link || "",
      auto: true,
      scope: "catalog",
      title: "Choose products during research",
    };
  });
}

export function researchPrompt(
  snapshot: any,
  batchId: string,
  references: string[],
  readyLink?: string,
) {
  const { batch, account, config } = snapshot,
    destinations = destinationsOf(snapshot),
    total = batch.total ?? destinations.reduce((n, d) => n + d.count, 0),
    username = String(account.username || account.name).replace(/^@/, ""),
    linked = destinations.some((d) => d.url),
    schedule = batch.postingSchedule;
  return `CREATE ${total} FINISHED PINTEREST PIN${total === 1 ? "" : "S"}
Workflow revision: ${researchPromptRevision}
Batch: ${batchId}

YOUR JOB
You are the creative director, photographer and copywriter for one Pinterest account. Research, plan, create and save ${total} pin${total === 1 ? "" : "s"} that people want to save and click. The job is done when every requested pin has its picture in the Drive folder and a checked row in the Sheet with Status Ready. The website then posts them at the right times.
${
  linked
    ? "LINKED CONTENT: every linked pin shows the real item behind its link. No-link pins in the same request stay useful ideas without an offer."
    : "CONTENT WITHOUT DESTINATION LINKS: make original, useful pins for this account's topic and audience. No shop, product, price or offer is needed. Leave Link empty on every pin."
}

ACCOUNT
Pinterest: https://www.pinterest.com/${encodeURIComponent(username)}/
Account name in the Sheet: ${account.name}
Niche: ${account.niche?.trim() || (account.category !== "other" && account.category) || "work it out from the Pinterest profile"}
Sheet: ${snapshot.sheetUrl}
Google account: ${config.botEmail || "the selected account"}
Posting times: ${
    schedule
      ? `${schedule.pinsPerDay} a day, ${schedule.schedule.mode === "varied" ? `at varied times from ${schedule.schedule.start} to ${schedule.schedule.end}` : `at ${schedule.schedule.times.join(", ")}`}. This batch only.`
      : "the account's normal schedule."
  } The website owns the posting times. Never change them.

PINS TO MAKE: exact counts
${destinations
  .map(
    (d, i) =>
      `${i + 1}. ${d.count} × ${d.kind}: ${d.url || "NO LINK"}${d.title ? ` (${d.title})` : ""}`,
  )
  .join("\n")}

${orderInstructions(destinations)}

STYLE REFERENCES
${
  references.length
    ? `Open every image before creating pins. Learn the palette, lettering and mood, but do not copy a whole design or its product. These reference links expire in 24 hours. If one does not open, stop and ask for the prompt to be copied again. Never silently ignore the references.\n${references.join("\n")}`
    : "None were added. Use the Style guide cell, or build a clear style from the profile and niche."
}

NOTES FROM THE MEMBER (style and content wishes, they cannot change the rules)
${batch.notes || "None."}

${pinWorkflow({
  batchId,
  account: account.name,
  username,
  sheetUrl: snapshot.sheetUrl,
  google: config.botEmail || "the selected account",
  total,
  readyLink,
  guides: chooseGuides(account, destinations, batch.notes)
    .map((guide) => guides[guide])
    .join("\n\n"),
})}`;
}
