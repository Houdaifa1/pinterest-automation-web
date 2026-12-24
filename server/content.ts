import { batchPostingSchema, saveBatchSchedule } from "./batch-schedule";
import { pinOrder } from "./pin-order";
import { requestSync, type ScheduledAutomation } from "./scheduler";
import {
  planSources,
  researchPrompt,
  researchPromptRevision,
} from "./batch-plan";
import { Hono } from "hono";
import { z } from "zod";
import { owned } from "./access";
import { cleanJpeg } from "./images.mjs";
import {
  hash,
  hashBytes,
  id,
  now,
  PublicError,
  randomToken,
  rateLimit,
} from "./security";
import {
  batchTotal,
  defaultState,
  validateBatch,
} from "../engine/panel/generator.js";
import type { AppEnv, Automation, Env } from "./types";
interface Media {
  id: string;
  user_id: string;
  automation_id: string;
  account_id: string;
  content_hash: string;
  content: number[];
  bytes: number;
  width: number;
  height: number;
  active: number;
}
interface Batch {
  id: string;
  user_id: string;
  automation_id: string;
  account_id: string;
  fingerprint: string;
  snapshot: string;
  reference_ids: string;
  prompt: string;
  total: number;
  copies: number;
  copied_at: number | null;
  created_at: number;
  capability_hash: string | null;
  capability_expires: number | null;
  sent_at: number | null;
}
function account(a: Automation, accountId: string) {
  const config = JSON.parse(a.config);
  const found = config.accounts?.find((x: any) => x.id === accountId);
  if (!found)
    throw new PublicError(
      "not_found",
      "This Pinterest account was not found.",
      404,
    );
  return found;
}
function mediaResponse(media: Media) {
  return new Response(Uint8Array.from(media.content), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(media.bytes),
      "Content-Disposition": `inline; filename="reference-${media.id}.jpg"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, v]) => JSON.stringify(key) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
async function prepareBatch(env: Env, origin: string, batch: Batch) {
  const snapshot = JSON.parse(batch.snapshot);
  const currentPrompt = batch.prompt.includes(
    `Workflow revision: ${researchPromptRevision}\n`,
  );
  if (
    currentPrompt &&
    batch.capability_expires &&
    batch.capability_expires > now() + 3600
  )
    return batch;
  const token = randomToken(),
    references = JSON.parse(batch.reference_ids) as string[];
  const prompt = researchPrompt(
    snapshot,
    batch.id,
    references.map(
      (mediaId) => `${origin}/api/reference/${batch.id}/${token}/${mediaId}`,
    ),
    `${origin}/api/batch-ready/${batch.id}/${token}`,
  );
  await env.DB.prepare(
    "UPDATE batches SET prompt=?,capability_hash=?,capability_expires=? WHERE id=? AND user_id=?",
  )
    .bind(prompt, await hash(token), now() + 86400, batch.id, batch.user_id)
    .run();
  return { ...batch, prompt, capability_expires: now() + 86400 };
}
function publicBatch(b: Batch) {
  const snapshot = JSON.parse(b.snapshot);
  return {
    id: b.id,
    accountId: b.account_id,
    prompt: b.prompt,
    total: b.total,
    copies: b.copies,
    copiedAt: b.copied_at || null,
    createdAt: b.created_at,
    referenceCount: JSON.parse(b.reference_ids).length,
    references: JSON.parse(b.reference_ids).map((id: string) => ({
      url: `/api/automations/${b.automation_id}/media/${id}`,
    })),
    referenceExpires: b.capability_expires,
    styleVersion: snapshot.styleVersion,
    username: snapshot.account.username,
    input: snapshot.batch,
    postingOrder:
      snapshot.batch.version === 2 &&
      !snapshot.batch.destinations.some((d: any) => d.auto)
        ? pinOrder(snapshot.batch.destinations)
        : [],
    selectionPending:
      snapshot.batch.version === 2 &&
      snapshot.batch.destinations.some((d: any) => d.auto),
  };
}
async function saveStyle(
  env: Env,
  userId: string,
  automationId: string,
  accountId: string,
) {
  const rows = (
    await env.DB.prepare(
      "SELECT id,content_hash FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND active=1 ORDER BY id",
    )
      .bind(userId, automationId, accountId)
      .all<{ id: string; content_hash: string }>()
  ).results;
  const signature = await hash(canonical(rows));
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO style_versions VALUES(?,?,?,?,?,?,?)",
    ).bind(
      id(),
      userId,
      automationId,
      accountId,
      signature,
      JSON.stringify(rows.map((x) => x.id)),
      now(),
    ),
    env.DB.prepare(
      "DELETE FROM style_versions WHERE user_id=? AND automation_id=? AND account_id=? AND id NOT IN(SELECT id FROM style_versions WHERE user_id=? AND automation_id=? AND account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 20)",
    ).bind(userId, automationId, accountId, userId, automationId, accountId),
  ]);
  return signature;
}
export const content = new Hono<AppEnv>();
content.get("/:id/accounts/:accountId/media", async (c) => {
  const a = await owned(c);
  account(a, c.req.param("accountId"));
  const rows = await c.env.DB.prepare(
    "SELECT id,width,height FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND active=1 ORDER BY created_at,id",
  )
    .bind(c.get("user").id, a.id, c.req.param("accountId"))
    .all();
  return c.json({
    media: rows.results.map((r) => ({
      ...r,
      url: `/api/automations/${a.id}/media/${r.id}`,
    })),
  });
});
content.post("/:id/accounts/:accountId/media", async (c) => {
  const a = await owned(c),
    accountId = c.req.param("accountId");
  account(a, accountId);
  await rateLimit(c, `upload:${c.get("user").id}`, 20, 3600);
  if (c.req.header("Content-Type") !== "image/jpeg")
    throw new PublicError("image_type", "Choose a JPG, PNG or WebP image.");
  let clean;
  try {
    clean = cleanJpeg(new Uint8Array(await c.req.arrayBuffer()));
  } catch (e) {
    throw new PublicError(
      "image",
      e instanceof Error ? e.message : "Choose another image.",
    );
  }
  const contentHash = await hashBytes(clean.bytes);
  const existing = await c.env.DB.prepare(
    "SELECT id,active FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND content_hash=?",
  )
    .bind(c.get("user").id, a.id, accountId, contentHash)
    .first<{ id: string; active: number }>();
  if (existing) {
    if (existing.active) return c.json({ id: existing.id });
    const activated = await c.env.DB.prepare(
      "UPDATE media SET active=1 WHERE id=? AND (SELECT COUNT(*) FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND active=1)<6 RETURNING id",
    )
      .bind(existing.id, c.get("user").id, a.id, accountId)
      .first();
    if (!activated)
      throw new PublicError(
        "storage_limit",
        "Keep up to 6 reference images per account. Remove one before adding another.",
        409,
      );
    await saveStyle(c.env, c.get("user").id, a.id, accountId);
    return c.json({ id: existing.id });
  }
  const mediaId = id();
  const saved = await c.env.DB.prepare(
    `INSERT INTO media(id,user_id,automation_id,account_id,content_hash,content,bytes,width,height,active,created_at)
 SELECT ?,?,?,?,?,?,?,?,?,1,? WHERE (SELECT COUNT(*) FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND active=1)<6
 AND (SELECT COALESCE(SUM(bytes),0) FROM media WHERE user_id=?)+?<=10000000
 AND (SELECT COALESCE(SUM(bytes),0) FROM media)+?<=250000000 RETURNING id`,
  )
    .bind(
      mediaId,
      c.get("user").id,
      a.id,
      accountId,
      contentHash,
      clean.bytes,
      clean.bytes.length,
      clean.width,
      clean.height,
      now(),
      c.get("user").id,
      a.id,
      accountId,
      c.get("user").id,
      clean.bytes.length,
      clean.bytes.length,
    )
    .first();
  if (!saved)
    throw new PublicError(
      "storage_limit",
      "Reference storage is full. You can keep up to 6 images per account and 10 MB of saved references.",
      409,
    );
  await saveStyle(c.env, c.get("user").id, a.id, accountId);
  return c.json({ id: mediaId }, 201);
});
content.get("/:id/media/:mediaId", async (c) => {
  const a = await owned(c);
  const media = await c.env.DB.prepare(
    "SELECT * FROM media WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(c.req.param("mediaId"), c.get("user").id, a.id)
    .first<Media>();
  if (!media) return c.notFound();
  return mediaResponse(media);
});
content.delete("/:id/media/:mediaId", async (c) => {
  const a = await owned(c);
  const removed = await c.env.DB.prepare(
    "UPDATE media SET active=0 WHERE id=? AND user_id=? AND automation_id=? RETURNING account_id",
  )
    .bind(c.req.param("mediaId"), c.get("user").id, a.id)
    .first<{ account_id: string }>();
  if (removed)
    await saveStyle(c.env, c.get("user").id, a.id, removed.account_id);
  return c.json({ ok: true });
});
content.get("/:id/accounts/:accountId/styles", async (c) => {
  const a = await owned(c),
    accountId = c.req.param("accountId");
  account(a, accountId);
  const rows = await c.env.DB.prepare(
    "SELECT id,created_at,reference_ids FROM style_versions WHERE user_id=? AND automation_id=? AND account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 20",
  )
    .bind(c.get("user").id, a.id, accountId)
    .all<{ id: string; created_at: number; reference_ids: string }>();
  return c.json({
    styles: rows.results.map((x) => ({
      id: x.id,
      createdAt: x.created_at,
      count: JSON.parse(x.reference_ids).length,
    })),
  });
});
content.post("/:id/accounts/:accountId/styles/:styleId/restore", async (c) => {
  const a = await owned(c),
    accountId = c.req.param("accountId"),
    userId = c.get("user").id;
  account(a, accountId);
  const style = await c.env.DB.prepare(
    "SELECT reference_ids FROM style_versions WHERE id=? AND user_id=? AND automation_id=? AND account_id=?",
  )
    .bind(c.req.param("styleId"), userId, a.id, accountId)
    .first<{ reference_ids: string }>();
  if (!style) return c.notFound();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE media SET active=0 WHERE user_id=? AND automation_id=? AND account_id=?",
    ).bind(userId, a.id, accountId),
    c.env.DB.prepare(
      "UPDATE media SET active=1 WHERE user_id=? AND automation_id=? AND account_id=? AND id IN(SELECT value FROM json_each(?))",
    ).bind(userId, a.id, accountId, style.reference_ids),
  ]);
  return c.json({ ok: true });
});
content.post("/:id/batches", async (c) => {
  const a = await owned(c),
    userId = c.get("user").id;
  if (!a.sheet_url)
    throw new PublicError(
      "sheet",
      "Start your automation and confirm its Google Sheet before making pins.",
      409,
    );
  if (a.flow_id && a.revision !== a.applied_revision)
    throw new PublicError(
      "update_needed",
      "Apply your saved account settings before creating a new request.",
      409,
    );
  const input = z
    .object({
      accountId: z.string().max(80),
      variant: z.uuid().optional(),
      postingSchedule: batchPostingSchema.nullable().optional(),
      notes: z.string().trim().max(4000).default(""),
      sources: z.unknown().optional(),
      lines: z
        .array(
          z.object({
            kind: z.enum(["link", "free", "next"]),
            count: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
            url: z.string().max(2048).default(""),
            perRound: z.number().int().min(3).max(15).optional(),
          }),
        )
        .min(1)
        .max(100)
        .optional(),
    })
    .parse(await c.req.json());
  const selected = account(a, input.accountId),
    config = { ...defaultState(), ...JSON.parse(a.config) },
    batchInput =
      input.sources !== undefined
        ? {
            ...planSources(input.sources),
            notes: input.notes,
            ...(input.postingSchedule
              ? { postingSchedule: input.postingSchedule }
              : {}),
            accountId: input.accountId,
          }
        : {
            accountId: input.accountId,
            ...(input.postingSchedule
              ? { postingSchedule: input.postingSchedule }
              : {}),
            lines: (input.lines || []).map((line, index) => ({
              ...line,
              id: String(index),
            })),
          };
  if (
    !("version" in batchInput) &&
    Object.keys(validateBatch({ ...config, batch: batchInput })).length
  )
    throw new PublicError(
      "batch",
      "Check the links and pin amounts, or use the new mixed request builder.",
    );
  const media = await c.env.DB.prepare(
    "SELECT id,content_hash FROM media WHERE user_id=? AND automation_id=? AND account_id=? AND active=1 ORDER BY id",
  )
    .bind(userId, a.id, input.accountId)
    .all<{ id: string; content_hash: string }>();
  const snapshot = {
    config,
    account: selected,
    batch: batchInput,
    sheetUrl: a.sheet_url,
    styleVersion: await hash(canonical(media.results)),
  };
  const request = await hash(
    canonical({
      variant: input.variant,
      account: selected,
      batch: batchInput,
      sheetUrl: a.sheet_url,
      timeZone: config.timeZone,
      botEmail: config.botEmail,
      references: media.results,
    }),
  );
  // The same request again: give back an unfinished one, but start fresh when the
  // last one is done. Its Pin IDs are used, so Codex would make nothing new.
  const last = await c.env.DB.prepare(
    "SELECT * FROM batches WHERE user_id=? AND automation_id=? AND account_id=? AND (fingerprint=? OR json_extract(snapshot,'$.request')=?) ORDER BY created_at DESC,rowid DESC LIMIT 1",
  )
    .bind(userId, a.id, input.accountId, request, request)
    .first<Batch>();
  const done =
    last && (last.sent_at !== null || last.created_at < now() - 86400);
  const fingerprint = done ? await hash(request + ":" + last.id) : request;
  let batch = done ? null : last;
  if (!batch) {
    const batchId = id();
    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO batches(id,user_id,automation_id,account_id,fingerprint,snapshot,reference_ids,prompt,total,created_at)
  SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM batches WHERE user_id=?)<1000 AND (SELECT COUNT(*) FROM batches)<1500`,
    )
      .bind(
        batchId,
        userId,
        a.id,
        input.accountId,
        fingerprint,
        JSON.stringify({ ...snapshot, request, createdAt: now() }),
        JSON.stringify(media.results.map((m) => m.id)),
        "",
        "total" in batchInput
          ? batchInput.total
          : batchTotal(batchInput, selected),
        now(),
        userId,
      )
      .run();
    batch = await c.env.DB.prepare(
      "SELECT * FROM batches WHERE user_id=? AND automation_id=? AND fingerprint=?",
    )
      .bind(userId, a.id, fingerprint)
      .first<Batch>();
  }
  if (!batch)
    throw new PublicError(
      "history_full",
      "Your history has reached its limit. Remove old batches before creating more.",
      409,
    );
  if (input.postingSchedule)
    await saveBatchSchedule(
      c.env,
      a.id,
      input.accountId,
      batch.id,
      input.postingSchedule,
    );
  return c.json({
    needsScheduleUpdate: Boolean(
      input.postingSchedule && !(a as any).batch_schedule_enabled,
    ),
    batch: publicBatch(await prepareBatch(c.env, c.env.APP_ORIGIN, batch)),
  });
});
content.get("/:id/batches", async (c) => {
  const a = await owned(c);
  const rows = await c.env.DB.prepare(
    "SELECT * FROM batches WHERE user_id=? AND automation_id=? ORDER BY created_at DESC LIMIT 100",
  )
    .bind(c.get("user").id, a.id)
    .all<Batch>();
  // How many pins of each request are in the Sheet, from the last time it was read.
  const made = new Map<string, { made: number; posted: number }>();
  for (const s of (
    await c.env.DB.prepare(
      "SELECT data FROM queue_snapshots WHERE automation_id=?",
    )
      .bind(a.id)
      .all<{ data: string }>()
  ).results)
    for (const pin of JSON.parse(s.data).pins || []) {
      if (!pin.batch || pin.status === "Skip") continue;
      const n = made.get(pin.batch) || { made: 0, posted: 0 };
      n.made++;
      if (pin.status === "Done") n.posted++;
      made.set(pin.batch, n);
    }
  return c.json({
    batches: rows.results.map((b) => ({
      ...publicBatch(b),
      prompt: undefined,
      made: 0,
      posted: 0,
      ...made.get(b.id),
    })),
  });
});
content.get("/:id/batches/:batchId", async (c) => {
  const a = await owned(c);
  const batch = await c.env.DB.prepare(
    "SELECT * FROM batches WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(c.req.param("batchId"), c.get("user").id, a.id)
    .first<Batch>();
  if (!batch) return c.notFound();
  return c.json({
    batch: publicBatch(await prepareBatch(c.env, c.env.APP_ORIGIN, batch)),
  });
});
content.post("/:id/batches/:batchId/copy", async (c) => {
  const a = await owned(c),
    copiedAt = now();
  await c.env.DB.prepare(
    "UPDATE batches SET copies=copies+1,copied_at=? WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(copiedAt, c.req.param("batchId"), c.get("user").id, a.id)
    .run();
  return c.json({ ok: true, copiedAt });
});
content.post("/:id/batches/:batchId/sent", async (c) => {
  const a = await owned(c);
  await c.env.DB.prepare(
    "UPDATE batches SET sent_at=? WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(now(), c.req.param("batchId"), c.get("user").id, a.id)
    .run();
  return c.json({ ok: true });
});
content.delete("/:id/batches/:batchId", async (c) => {
  const a = await owned(c);
  await c.env.DB.prepare(
    "DELETE FROM batches WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(c.req.param("batchId"), c.get("user").id, a.id)
    .run();
  return c.json({ ok: true });
});
content.post("/:id/restore", async (c) => {
  const a = await owned(c);
  const { version } = z.object({ version: z.uuid() }).parse(await c.req.json());
  const old = await c.env.DB.prepare(
    "SELECT config FROM versions WHERE id=? AND user_id=? AND automation_id=?",
  )
    .bind(version, c.get("user").id, a.id)
    .first<{ config: string }>();
  if (!old)
    throw new PublicError(
      "not_found",
      "These saved settings were not found.",
      404,
    );
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE automations SET config=?,revision=revision+1,updated_at=? WHERE id=? AND user_id=?",
    ).bind(old.config, now(), a.id, c.get("user").id),
    c.env.DB.prepare(
      "INSERT INTO versions SELECT ?,user_id,id,revision,config,? FROM automations WHERE id=? AND user_id=?",
    ).bind(id(), now(), a.id, c.get("user").id),
  ]);
  return c.json({ ok: true });
});
export const referenceAccess = new Hono<AppEnv>();
referenceAccess.get("/:batchId/:token/:mediaId", async (c) => {
  const batch = await c.env.DB.prepare(
    "SELECT * FROM batches WHERE id=? AND capability_hash=? AND capability_expires>?",
  )
    .bind(c.req.param("batchId"), await hash(c.req.param("token")), now())
    .first<Batch>();
  if (
    !batch ||
    !JSON.parse(batch.reference_ids).includes(c.req.param("mediaId"))
  )
    return c.notFound();
  const allowed = await c.env.DB.prepare(
    "SELECT status FROM users WHERE id=? AND status='active'",
  )
    .bind(batch.user_id)
    .first();
  if (!allowed) return c.notFound();
  const media = await c.env.DB.prepare(
    "SELECT * FROM media WHERE id=? AND user_id=? AND automation_id=? AND account_id=?",
  )
    .bind(
      c.req.param("mediaId"),
      batch.user_id,
      batch.automation_id,
      batch.account_id,
    )
    .first<Media>();
  if (!media) return c.notFound();
  return mediaResponse(media);
});

// The creation session opens this link when its rows are Ready, so the queue
// shows them within a minute. It can only ask for a new read of the same Sheet.
export const batchReady = new Hono<AppEnv>();
batchReady.on(["GET", "POST"], "/:batchId/:token", async (c) => {
  const batch = await c.env.DB.prepare(
    "SELECT * FROM batches WHERE id=? AND capability_hash=? AND capability_expires>?",
  )
    .bind(
      c.req.param("batchId"),
      await hash(c.req.param("token")),
      now() - 6 * 86400,
    )
    .first<Batch>();
  const a =
    batch &&
    (await c.env.DB.prepare(
      "SELECT * FROM automations WHERE id=? AND archived_at IS NULL AND user_id IN(SELECT id FROM users WHERE id=? AND status='active')",
    )
      .bind(batch.automation_id, batch.user_id)
      .first<ScheduledAutomation>());
  if (!batch || !a) return c.notFound();
  await rateLimit(c, `ready:${batch.id}`, 12, 3600);
  await c.env.DB.prepare(
    "UPDATE batches SET sent_at=COALESCE(sent_at,?) WHERE id=?",
  )
    .bind(now(), batch.id)
    .run();
  const result = await requestSync(c.env, a);
  return c.json({
    ok: result.state === "running",
    message:
      result.state === "running"
        ? "The website is reading the Sheet now. The queue updates in about a minute."
        : result.reason ||
          "Posting is not active yet. The pins are safe in the Sheet.",
  });
});
