import { Hono } from "hono";
import { z } from "zod";
import { owned } from "./access";
import { now, PublicError } from "./security";
import type { AppEnv, Env } from "./types";
// Pictures only make the queue easier to read. Nothing about posting depends on them.
const WAITING = ["Ready", "Draft", "Error", "Needs review", "Posting"];
const PER_ACCOUNT = 200;
const PER_RUN = 40;
const MAX_BYTES = 120000;
// The database holds 500 MB. Pictures stop long before that, everything else goes on.
const FULL = 300000000;

type Pin = { id: string; status: string; media: string; pinUrl?: string };

// Which waiting pins still need a picture. Pins that left the queue give theirs back.
export async function wantedPictures(
  env: Env,
  automationId: string,
  accountId: string,
  pins: Pin[],
) {
  const waiting = pins
    .filter((p) => WAITING.includes(p.status) && p.media)
    .slice(0, PER_ACCOUNT);
  const list = await env.DB.prepare(
      "SELECT pin_id,media FROM pin_pictures WHERE automation_id=? AND account_id=?",
    )
      .bind(automationId, accountId)
      .all<{ pin_id: string; media: string }>(),
    saved = list.results;
  const current = new Map(waiting.map((p) => [p.id, p.media]));
  const old = saved.filter((s) => current.get(s.pin_id) !== s.media);
  if (old.length)
    await env.DB.prepare(
      "DELETE FROM pin_pictures WHERE automation_id=? AND account_id=? AND pin_id IN(SELECT value FROM json_each(?))",
    )
      .bind(automationId, accountId, JSON.stringify(old.map((s) => s.pin_id)))
      .run();
  if ((list.meta.size_after || 0) > FULL) return [];
  const have = new Set(
    saved.filter((s) => current.get(s.pin_id) === s.media).map((s) => s.pin_id),
  );
  return waiting
    .filter((p) => !have.has(p.id))
    .slice(0, PER_RUN)
    .map((p) => p.id);
}
function imageType(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "image/png";
  const word = (at: number) => String.fromCharCode(...b.slice(at, at + 4));
  if (word(0) === "RIFF" && word(8) === "WEBP") return "image/webp";
  return "";
}
export const pictureSchema = z.object({
  account: z.string().max(80),
  pinId: z.string().max(100),
  media: z.string().max(2000),
  data: z.string().max(Math.ceil(MAX_BYTES / 3) * 4),
});
export async function savePicture(
  env: Env,
  automationId: string,
  accountId: string,
  body: z.infer<typeof pictureSchema>,
) {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(body.data), (c) => c.charCodeAt(0));
  } catch {
    throw new PublicError("picture", "This picture could not be read.");
  }
  const type = imageType(bytes);
  if (!type || bytes.length > MAX_BYTES)
    throw new PublicError("picture", "This picture could not be used.");
  const snapshot = await env.DB.prepare(
    "SELECT data FROM queue_snapshots WHERE automation_id=? AND account_id=?",
  )
    .bind(automationId, accountId)
    .first<{ data: string }>();
  const known = JSON.parse(snapshot?.data || '{"pins":[]}').pins.some(
    (p: Pin) =>
      p.id === body.pinId &&
      p.media === body.media &&
      WAITING.includes(p.status),
  );
  if (!known) return false;
  const saved = await env.DB.prepare(
    "INSERT OR REPLACE INTO pin_pictures(automation_id,account_id,pin_id,media,type,bytes,content,created_at) VALUES(?,?,?,?,?,?,?,?)",
  )
    .bind(
      automationId,
      accountId,
      body.pinId,
      body.media,
      type,
      bytes.length,
      bytes,
      now(),
    )
    .run();
  return Boolean(saved.meta.changes);
}
export const pictures = new Hono<AppEnv>();
pictures.get("/:id/pictures/:accountId/:pinId", async (c) => {
  const a = await owned(c);
  const picture = await c.env.DB.prepare(
    "SELECT type,content FROM pin_pictures WHERE automation_id=? AND account_id=? AND pin_id=?",
  )
    .bind(a.id, c.req.param("accountId"), c.req.param("pinId"))
    .first<{ type: string; content: ArrayBuffer }>();
  if (!picture) return c.notFound();
  return new Response(new Uint8Array(picture.content), {
    headers: { "Content-Type": picture.type },
  });
});
const pinNumber = (url = "") =>
  url.match(/^https:\/\/(?:www\.)?pinterest\.com\/pin\/(\d{5,30})\/?$/)?.[1];
// Posted pins are public, so Pinterest gives their picture and text without a login.
pictures.get("/:id/posted/:accountId", async (c) => {
  const a = await owned(c),
    asked = new Set((c.req.query("pins") || "").split(",").slice(0, 25));
  const snapshot = await c.env.DB.prepare(
    "SELECT data FROM queue_snapshots WHERE automation_id=? AND account_id=?",
  )
    .bind(a.id, c.req.param("accountId"))
    .first<{ data: string }>();
  // Only this account's own posted pins, so this is not an open door to Pinterest.
  const numbers = (JSON.parse(snapshot?.data || '{"pins":[]}').pins as Pin[])
    .map((p) => pinNumber(p.pinUrl))
    .filter((n): n is string => Boolean(n && asked.has(n)));
  if (!numbers.length) return c.json({ pins: {} });
  const found: Record<string, { image: string; tags: string[] }> = {};
  try {
    const response = await fetch(
      `https://widgets.pinterest.com/v3/pidgets/pins/info/?pin_ids=${numbers.join(",")}`,
      { signal: AbortSignal.timeout(8000) },
    );
    const body: any = await response.json();
    for (const [i, pin] of (body.data || []).entries()) {
      const image = Object.values<any>(pin?.images || {})[0]?.url || "";
      // Pinterest can answer with the number of a merged pin, so keep the asked order.
      if (/^https:\/\/i\.pinimg\.com\/\d+x[^/]*\//.test(image))
        found[numbers[i]] = {
          image: image.replace(/\.com\/[^/]+\//, ".com/474x/"),
          tags: tagsIn(String(pin.description || "")),
        };
    }
  } catch {
    // Without pictures the queue still shows its titles. The next visit asks again.
    return c.json({ pins: {} }, 503);
  }
  return c.json({ pins: found });
});
export const tagsIn = (text: string) => [
  ...new Set(text.match(/#[\p{L}\p{N}_]+/gu) || []),
];
