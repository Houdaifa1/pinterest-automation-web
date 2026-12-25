import { pictureSchema, savePicture, wantedPictures } from "./pictures";
import { Hono } from "hono";
import { z } from "zod";
import { owned } from "./access";
import {
  batchPolicies,
  batchPostingSchema,
  saveBatchSchedule,
} from "./batch-schedule";
import { ap, getIntegration } from "./activepieces";
import { plainReason, postingHealth } from "../shared/posting-health";
import { reconcile } from "./deployment";
import { startRun } from "./run-start";
import {
  dailyMinutes,
  localDay,
  minutes as clock,
  nextDay,
  scheduleSchema,
  utcFor,
} from "./schedule-plan";
import { hash, id, now, PublicError, randomToken, rateLimit } from "./security";
import type { AppEnv, Automation, Env } from "./types";
export type ScheduledAutomation = Automation & {
  scheduler_enabled: number;
  planned_through: string | null;
  flow_version_id: string | null;
};
export async function ensurePlan(
  env: Env,
  a: ScheduledAutomation,
  at = now(),
  requestedDay?: string,
) {
  if (
    !a.scheduler_enabled ||
    !a.applied_config ||
    a.operation_id ||
    !["running", "paused"].includes(a.status)
  )
    return;
  const config = JSON.parse(a.applied_config),
    policies = await batchPolicies(env, a),
    today = requestedDay || localDay(at, config.timeZone),
    through = nextDay(today, requestedDay ? 1 : 2);
  const keys = await Promise.all(
    policies.map(async (p: any) => ({
      ...p,
      key: await hash(JSON.stringify([p.batchId, p.pinsPerDay, p.schedule])),
    })),
  );
  const scope = JSON.stringify(keys.map((p) => [p.accountId, p.key]));
  // Already planned, also when the queue page asks for a day inside this range.
  if (
    (a as any).plan_scope === scope &&
    a.planned_through &&
    a.planned_through >= through
  )
    return;
  for (const account of config.accounts.filter((x: any) => x.on)) {
    const policy = keys.find((p) => p.accountId === account.id)!;
    const mutations = [
      env.DB.prepare(
        "INSERT INTO account_batch_state VALUES(?,?,?) ON CONFLICT(automation_id,account_id) DO UPDATE SET batch_id=excluded.batch_id",
      ).bind(a.id, account.id, policy.batchId),
    ];
    // Adopt existing default slots without rerolling saved times or losing removals.
    if (!policy.batchId)
      mutations.push(
        env.DB.prepare(
          "UPDATE schedule_jobs SET plan_key=? WHERE automation_id=? AND account_id=? AND plan_key='' AND batch_id='' AND schedule_revision=? AND planned_at>=?",
        ).bind(
          policy.key,
          a.id,
          account.id,
          a.applied_revision,
          at - 2 * 86400,
        ),
      );
    mutations.push(
      env.DB.prepare(
        "UPDATE schedule_jobs SET status='cancelled',detail='Posting policy changed' WHERE automation_id=? AND account_id=? AND origin='scheduled' AND status IN('pending','dispatched','claimed') AND plan_key<>? AND planned_at>=?",
      ).bind(a.id, account.id, policy.key, at),
    );
    mutations.push(
      env.DB.prepare(
        "UPDATE schedule_jobs SET status='pending',detail=NULL,schedule_revision=? WHERE automation_id=? AND account_id=? AND origin='scheduled' AND status='cancelled' AND (detail='Posting policy changed' OR (schedule_revision<>? AND detail IS NOT 'Removed from this day')) AND plan_key=? AND planned_at>=?",
      ).bind(
        a.applied_revision,
        a.id,
        account.id,
        a.applied_revision,
        policy.key,
        at,
      ),
    );
    for (let d = today; d < through; d = nextDay(d)) {
      const token = id(),
        rows = dailyMinutes(policy.schedule, policy.pinsPerDay)
          .map((minute) => utcFor(d, minute, config.timeZone))
          .filter((v): v is number => v !== null)
          .map((planned) => ({
            id: id(),
            at: planned,
            status: planned < at ? "skipped" : "pending",
          }));
      // A batch that arrives late in the day still gets a time today, if the window is open.
      if (
        policy.batchId &&
        d === localDay(at, config.timeZone) &&
        policy.schedule.mode === "varied" &&
        rows.length &&
        rows.every((r) => r.at < at)
      ) {
        const close = utcFor(d, clock(policy.schedule.end), config.timeZone),
          open = at + 300;
        if (close && close > open)
          rows[rows.length - 1].at =
            open + Math.floor((Math.random() * (close - open)) / 60) * 60;
      }
      const existing = (
        await env.DB.prepare(
          // The "+" keeps the database on the index by day instead of the whole account.
          "SELECT id,planned_at,status,detail FROM schedule_jobs WHERE automation_id=? AND +account_id=? AND local_day=? AND origin='scheduled' AND schedule_revision=? AND (plan_key=? OR (plan_key='' AND batch_id='' AND ?='')) ORDER BY planned_at",
        )
          .bind(
            a.id,
            account.id,
            d,
            a.applied_revision,
            policy.key,
            policy.batchId,
          )
          .all<any>()
      ).results;
      const saved = existing.length
        ? existing.map((j) => ({
            id: j.id,
            at: j.planned_at,
            removed:
              j.status === "cancelled" && j.detail === "Removed from this day"
                ? 1
                : 0,
          }))
        : rows;
      mutations.push(
        env.DB.prepare(
          "INSERT INTO schedule_day_plans VALUES(?,?,?,?,?,?) ON CONFLICT(automation_id,account_id,local_day,plan_key) DO NOTHING",
        ).bind(a.id, account.id, d, policy.key, token, JSON.stringify(saved)),
      );
      mutations.push(
        env.DB.prepare(
          `INSERT INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status,batch_id,plan_key,detail)
        SELECT json_extract(value,'$.id'),?,?,?, ?,json_extract(value,'$.at'),?,CASE WHEN json_extract(value,'$.removed')=1 THEN 'cancelled' WHEN json_extract(value,'$.at')<? THEN 'skipped' ELSE 'pending' END,?,?,CASE WHEN json_extract(value,'$.removed')=1 THEN 'Removed from this day' ELSE NULL END
        FROM json_each((SELECT plan FROM schedule_day_plans WHERE automation_id=? AND account_id=? AND local_day=? AND plan_key=?)) WHERE true
        ON CONFLICT(id) DO NOTHING
        ON CONFLICT(automation_id,account_id,planned_at) DO UPDATE SET id=excluded.id,account_name=excluded.account_name,schedule_revision=excluded.schedule_revision,local_day=excluded.local_day,status=excluded.status,lease_token=NULL,started_at=NULL,finished_at=NULL,remote_run_id=NULL,detail=excluded.detail,batch_id=excluded.batch_id,plan_key=excluded.plan_key
        WHERE schedule_jobs.status='cancelled' AND schedule_jobs.planned_at>=? AND (schedule_jobs.schedule_revision<>excluded.schedule_revision OR schedule_jobs.plan_key<>excluded.plan_key)`,
        ).bind(
          a.id,
          account.id,
          account.name,
          a.applied_revision,
          d,
          at,
          policy.batchId,
          policy.key,
          a.id,
          account.id,
          d,
          policy.key,
          at,
        ),
      );
    }
    await env.DB.batch(mutations);
  }
  if (!requestedDay)
    await env.DB.prepare(
      "UPDATE automations SET planned_through=?,plan_scope=? WHERE id=? AND applied_revision=?",
    )
      .bind(through, scope, a.id, a.applied_revision)
      .run();
}

function plannedAhead(a: ScheduledAutomation, at: number) {
  if (!a.planned_through || !a.applied_config) return false;
  const zone = JSON.parse(a.applied_config).timeZone;
  return a.planned_through >= nextDay(localDay(at, zone), 2);
}
function rememberSlotEdit(env: Env, automationId: string, jobId: string) {
  return env.DB.prepare(
    `UPDATE schedule_day_plans SET plan=(SELECT json_group_array(json(CASE WHEN json_extract(value,'$.id')=j.id THEN json_set(value,'$.at',j.planned_at,'$.removed',CASE WHEN j.status='cancelled' AND j.detail='Removed from this day' THEN 1 ELSE 0 END) ELSE value END)) FROM json_each(plan))
    FROM schedule_jobs j WHERE j.id=? AND j.automation_id=? AND schedule_day_plans.automation_id=j.automation_id AND schedule_day_plans.account_id=j.account_id AND schedule_day_plans.local_day=j.local_day AND schedule_day_plans.plan_key=j.plan_key`,
  ).bind(jobId, automationId);
}
export function pendingPlanChanges(
  env: Env,
  previous: Automation,
  configText: string,
  revision: number,
  at = now(),
  operation?: string,
) {
  const old = JSON.parse(previous.applied_config || "{}"),
    next = JSON.parse(configText);
  const key = (config: any, account: any) =>
    JSON.stringify({
      zone: config.timeZone,
      name: account.name,
      username: account.username,
      connection: account.connection,
      on: account.on,
      count: account.pinsPerDay,
      cap: account.legacyDailyCap,
      schedule: account.schedule
        ? {
            mode: account.schedule.mode,
            start: account.schedule.start,
            end: account.schedule.end,
            minSpacing: account.schedule.minSpacing,
            spacingMode: account.schedule.spacingMode,
            times: [...account.schedule.times].sort(),
          }
        : [...account.hours].sort((a: number, b: number) => a - b),
    });
  const keep = (next.accounts || [])
    .filter((account: any) => {
      const before = old.accounts?.find((a: any) => a.id === account.id);
      return account.on && before && key(old, before) === key(next, account);
    })
    .map((a: any) => a.id);
  const prepared = (sql: string, ...values: any[]) =>
    env.DB.prepare(
      sql +
        (operation
          ? " AND EXISTS(SELECT 1 FROM automations guard WHERE guard.id=? AND guard.operation_id=? AND guard.applied_revision=?)"
          : ""),
    ).bind(...values, ...(operation ? [previous.id, operation, revision] : []));
  return [
    prepared(
      "UPDATE schedule_jobs SET schedule_revision=? WHERE automation_id=? AND (status='pending' OR (status='cancelled' AND detail='Removed from this day')) AND planned_at>=? AND schedule_revision=? AND account_id IN(SELECT value FROM json_each(?))",
      revision,
      previous.id,
      // A post still waiting out a failure keeps its place too.
      at - LATE_WINDOW,
      previous.applied_revision,
      JSON.stringify(keep),
    ),
    prepared(
      "UPDATE schedule_jobs SET status='cancelled' WHERE automation_id=? AND status IN('pending','dispatched','claimed') AND schedule_revision<>?",
      previous.id,
      revision,
    ),
    prepared(
      "UPDATE automations SET planned_through=NULL WHERE id=?",
      previous.id,
    ),
  ];
}
// A slot stays open this long, so a short outage costs minutes instead of a day.
const LATE_WINDOW = 3 * 3600;
const RETRY_AFTER = 300;
// A run takes its jobs within seconds. After this it is safe to start another one:
// a job can be claimed only once, so two runs can never publish the same slot.
const UNCLAIMED_AFTER = 180;
const CLAIMED_AFTER = 600;
const RUN_LIMIT = 900;
// A button press is about now, so it does not wait around like a slot does.
const PRESS_WINDOW = 900;
const MAX_STARTS = 3;

export type DispatchResult = { started: boolean; reason?: string };
export async function dispatchAutomation(env: Env, a: ScheduledAutomation) {
  return (await dispatchDue(env, a)).started;
}
async function dueJobs(env: Env, a: ScheduledAutomation, at: number) {
  const rows = (
    await env.DB.prepare(
      "SELECT * FROM schedule_jobs WHERE automation_id=? AND status='pending' AND planned_at<=? AND planned_at>=CASE WHEN origin='scheduled' THEN ? ELSE ? END AND schedule_revision=? ORDER BY planned_at,id LIMIT 100",
    )
      .bind(a.id, at, at - LATE_WINDOW, at - PRESS_WINDOW, a.applied_revision)
      .all<any>()
  ).results;
  const eligible =
    a.status === "paused" ? rows.filter((j) => j.account_id === "_sync") : rows;
  // After an outage only the newest slot of an account runs. Never a burst.
  const newest = new Map<string, string>();
  for (const j of eligible)
    if (j.origin === "scheduled") newest.set(j.account_id, j.id);
  const replaced = eligible.filter(
    (j) => j.origin === "scheduled" && newest.get(j.account_id) !== j.id,
  );
  if (replaced.length)
    await env.DB.prepare(
      "UPDATE schedule_jobs SET status='missed',detail=COALESCE(NULLIF(detail,''),'Posting was not possible at this time.')||' A later time replaced it.' WHERE id IN(SELECT value FROM json_each(?)) AND status='pending'",
    )
      .bind(JSON.stringify(replaced.map((j) => j.id)))
      .run();
  const gone = new Set(replaced.map((j) => j.id));
  const open = eligible.filter(
    (j) =>
      !gone.has(j.id) && !(j.started_at && j.started_at > at - RETRY_AFTER),
  );
  return open.filter(
    (j, i) => open.findIndex((x) => x.account_id === j.account_id) === i,
  );
}
async function settleLostStarts(env: Env, automationId: string, at: number) {
  const lost =
    "automation_id=? AND status IN('dispatched','claimed') AND started_at<CASE status WHEN 'dispatched' THEN ? ELSE ? END";
  const times = [automationId, at - UNCLAIMED_AFTER, at - CLAIMED_AFTER];
  await env.DB.batch([
    // Starting costs a run credit, so stop when the flow itself keeps failing.
    env.DB.prepare(
      `UPDATE schedule_jobs SET status='review',detail='Activepieces started ${MAX_STARTS} times but the run failed before posting. Check your Google and Pinterest logins in Activepieces.' WHERE ${lost} AND attempts>=${MAX_STARTS}`,
    ).bind(...times),
    env.DB.prepare(
      `UPDATE schedule_jobs SET status='pending',lease_token=NULL,remote_run_id=NULL,started_at=NULL,detail='Activepieces did not pick this up. Starting again.' WHERE ${lost}`,
    ).bind(...times),
  ]);
}
// Posting works again: posts that were waiting out a failure go at the next minute.
export function releaseWaiting(env: Env, automationId: string) {
  return env.DB.prepare(
    "UPDATE schedule_jobs SET started_at=NULL,detail=CASE WHEN origin='scheduled' THEN NULL ELSE origin END WHERE automation_id=? AND status='pending' AND started_at IS NOT NULL",
  ).bind(automationId);
}
export async function dispatchDue(
  env: Env,
  input: ScheduledAutomation,
): Promise<DispatchResult> {
  let a = input;
  if (
    !["running", "paused"].includes(a.status) ||
    !a.scheduler_enabled ||
    !a.flow_id
  )
    return { started: false };
  const at = now();
  await settleLostStarts(env, a.id, at);
  // Look in our own database first. Most minutes have nothing to do.
  let selected = await dueJobs(env, a, at);
  if (!selected.length) return { started: false };
  const busy = await env.DB.prepare(
    "SELECT id FROM schedule_jobs WHERE automation_id=? AND status IN('dispatched','claimed','started') LIMIT 1",
  )
    .bind(a.id)
    .first();
  if (busy)
    return {
      started: false,
      reason: "Another run is finishing. Yours starts right after it.",
    };
  const hold = async (reason: string) => {
    await env.DB.prepare(
      "UPDATE schedule_jobs SET started_at=?,detail=? WHERE id IN(SELECT value FROM json_each(?)) AND status='pending'",
    )
      .bind(at, reason, JSON.stringify(selected.map((j) => j.id)))
      .run();
    return { started: false, reason };
  };
  try {
    const { key } = await getIntegration(env, a.user_id, a);
    const remote = await ap(key, `/flows/${encodeURIComponent(a.flow_id!)}`);
    // An open draft is harmless: Activepieces only runs the published version.
    if (
      remote.status !== (a.status === "paused" ? "DISABLED" : "ENABLED") ||
      remote.publishedVersionId !== a.flow_version_id
    ) {
      const result = await reconcile(env, a.user_id, a).catch(() => null);
      if (result && "pending" in result && result.pending)
        return { started: false, reason: UPDATING };
      const fresh = await env.DB.prepare("SELECT * FROM automations WHERE id=?")
        .bind(a.id)
        .first<ScheduledAutomation>();
      if (
        !result ||
        !fresh ||
        fresh.status !== a.status ||
        fresh.flow_version_id !== remote.publishedVersionId
      ) {
        if (fresh?.status === a.status)
          await env.DB.prepare(
            "UPDATE automations SET status='problem',error_code='external_change' WHERE id=? AND operation_id IS NULL",
          )
            .bind(a.id)
            .run();
        return hold(
          fresh?.status === "paused"
            ? "The flow is paused in Activepieces."
            : "The flow was changed in Activepieces.",
        );
      }
      a = fresh;
      selected = await dueJobs(env, a, at);
      if (!selected.length) return { started: false };
    }
  } catch (e) {
    return hold(reasonOf(e));
  }
  const operation = id();
  const got = await env.DB.prepare(
    "UPDATE automations SET operation_id=?,operation_started_at=? WHERE id=? AND status=? AND (operation_id IS NULL OR operation_started_at<?) RETURNING id",
  )
    .bind(operation, at, a.id, a.status, at - 180)
    .first();
  if (!got) return { started: false, reason: UPDATING };
  const ids = JSON.stringify(selected.map((j) => j.id));
  try {
    const taken = await env.DB.prepare(
      "UPDATE schedule_jobs SET status='dispatched',started_at=?,attempts=attempts+1 WHERE id IN(SELECT value FROM json_each(?)) AND status='pending' AND NOT EXISTS(SELECT 1 FROM schedule_jobs other WHERE other.automation_id=? AND other.status IN('dispatched','claimed','started'))",
    )
      .bind(at, ids, a.id)
      .run();
    if (!taken.meta.changes) return { started: false };
    try {
      const { integration, key } = await getIntegration(env, a.user_id, a);
      const run = await startRun(env, a, key, integration.project_id);
      await env.DB.prepare(
        "UPDATE schedule_jobs SET remote_run_id=?,detail=CASE WHEN origin='scheduled' THEN NULL ELSE detail END WHERE id IN(SELECT value FROM json_each(?))",
      )
        .bind(run, ids)
        .run();
      await releaseWaiting(env, a.id).run();
      return { started: true };
    } catch (e) {
      const reason = reasonOf(e);
      // No clear answer: the run may have started, so wait before trying again.
      const unclear =
        !(e instanceof PublicError) ||
        ["service_unavailable", "service_error", "service_response"].includes(
          e.code,
        );
      await env.DB.prepare(
        "UPDATE schedule_jobs SET status=CASE WHEN ?1 THEN status ELSE 'pending' END,attempts=attempts-CASE WHEN ?1 THEN 0 ELSE 1 END,detail=?2 WHERE id IN(SELECT value FROM json_each(?3)) AND status='dispatched'",
      )
        .bind(unclear ? 1 : 0, reason, ids)
        .run();
      return { started: false, reason };
    }
  } finally {
    await env.DB.prepare(
      "UPDATE automations SET operation_id=NULL WHERE id=? AND operation_id=?",
    )
      .bind(a.id, operation)
      .run();
  }
}
const UPDATING =
  "Your settings are being updated. Posting continues right after.";
const reasonOf = (e: unknown) =>
  e instanceof PublicError
    ? e.message
    : "Activepieces could not be reached. Trying again.";
export async function tick(env: Env, at = now()) {
  const minute = Math.floor(at / 60);
  // One look at what is due or running. In most minutes there is nothing, and then
  // nothing else is asked.
  const open = new Set(
    (
      await env.DB.prepare(
        "SELECT automation_id FROM schedule_jobs WHERE status='pending' AND planned_at<=? UNION SELECT automation_id FROM schedule_jobs WHERE status IN('dispatched','claimed','started')",
      )
        .bind(at)
        .all<{ automation_id: string }>()
    ).results.map((r) => r.automation_id),
  );
  if (open.size)
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE schedule_jobs SET status='missed',detail=COALESCE(NULLIF(detail,''),'Posting was not possible at this time.') WHERE status='pending' AND planned_at<? AND planned_at<CASE WHEN origin='scheduled' THEN ? ELSE ? END",
      ).bind(at - PRESS_WINDOW, at - LATE_WINDOW, at - PRESS_WINDOW),
      env.DB.prepare(
        "UPDATE schedule_jobs SET status='review',detail='The run stopped before it finished. This pin will not be posted twice.' WHERE status='started' AND started_at<?",
      ).bind(at - RUN_LIMIT),
      env.DB.prepare(
        "UPDATE schedule_jobs SET status='missed',detail=COALESCE(NULLIF(detail,''),'Activepieces did not start in time.') WHERE status IN('dispatched','claimed') AND planned_at<? AND started_at<?",
      ).bind(at - LATE_WINDOW, at - CLAIMED_AFTER),
    ]);
  if (open.size || minute % 15 === 0)
    await env.DB.prepare(
      "UPDATE queue_commands SET status='conflict',detail='Sync was interrupted. Check the Sheet and refresh before making another change.' WHERE status='processing' AND started_at<?",
    )
      .bind(at - RUN_LIMIT)
      .run();
  // Once a day: logins that ended and old counters. Never a member's own data.
  if (minute % 1440 === 200)
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessions WHERE expires_at<?").bind(at),
      env.DB.prepare("DELETE FROM rate_limits WHERE reset_at<?").bind(
        at - 86400,
      ),
      // Small copies of pictures for automations that are put away. The files stay in Drive.
      env.DB.prepare(
        "DELETE FROM pin_pictures WHERE automation_id IN(SELECT id FROM automations WHERE archived_at IS NOT NULL)",
      ),
    ]);
  const automations = (
    await env.DB.prepare(
      "SELECT * FROM automations WHERE scheduler_enabled=1 AND (status='running' OR (status='problem' AND error_code='external_change' AND bootstrap=0 AND revision=applied_revision)) AND archived_at IS NULL AND user_id IN(SELECT id FROM users WHERE status='active') LIMIT 500",
    ).all<ScheduledAutomation>()
  ).results;
  let dispatched = 0;
  const work = async (a: ScheduledAutomation) => {
    try {
      if (a.status === "problem") {
        // Check again every ten minutes, so a false alarm clears without a visit.
        if (minute % 10) return;
        await reconcile(env, a.user_id, a);
        return;
      }
      // New pins, times and settings plan themselves. Here only a new day matters,
      // and a look every 15 minutes for pins that may post from a certain time.
      if (minute % 15 === 0 || !plannedAhead(a, at))
        await ensurePlan(env, a, at);
      if (open.has(a.id) && (await dispatchAutomation(env, a))) dispatched++;
    } catch {
      /* One unavailable provider cannot stop the other members. */
    }
  };
  // Side by side, so one slow account does not delay everyone else.
  for (let i = 0; i < automations.length; i += 8)
    await Promise.all(automations.slice(i, i + 8).map(work));
  return { checked: automations.length, dispatched };
}
// What really happened last for each account: the newest slot that was tried.
export async function lastSlots(env: Env, automationIds: string[]) {
  const rows = (
    await env.DB.prepare(
      "SELECT * FROM (SELECT automation_id,account_id,status,detail,planned_at,started_at,ROW_NUMBER() OVER(PARTITION BY automation_id,account_id ORDER BY planned_at DESC) AS n FROM schedule_jobs WHERE automation_id IN(SELECT value FROM json_each(?)) AND planned_at BETWEEN ? AND ? AND status NOT IN('cancelled','skipped') AND NOT(status='pending' AND started_at IS NULL)) WHERE n=1",
    )
      .bind(JSON.stringify(automationIds), now() - 7 * 86400, now())
      .all<any>()
  ).results;
  return (automationId: string, accountId: string) =>
    rows.find(
      (r) => r.automation_id === automationId && r.account_id === accountId,
    ) || null;
}
const SYNC_FRESH = 600;
// Reads the Sheet again. Automatic requests are skipped while the last read is recent.
export async function requestSync(
  env: Env,
  a: ScheduledAutomation,
  options: { requestId?: string; automatic?: boolean } = {},
): Promise<{ state: "running" | "fresh" | "off" | "failed"; reason?: string }> {
  if (
    !a.scheduler_enabled ||
    !a.flow_id ||
    !["running", "paused"].includes(a.status)
  )
    return { state: "off" };
  const at = now();
  const last = await env.DB.prepare(
    "SELECT status,planned_at,detail FROM schedule_jobs WHERE automation_id=? AND account_id='_sync' AND planned_at>=? ORDER BY planned_at DESC LIMIT 1",
  )
    .bind(a.id, at - PRESS_WINDOW)
    .first<any>();
  // A read that has not begun will also see the newest rows, so join it. One that is
  // already under way may have passed them, so a real request gets its own read next.
  if (
    last &&
    (["pending", "dispatched"].includes(last.status) ||
      (options.automatic && ["claimed", "started"].includes(last.status)))
  ) {
    await dispatchDue(env, a);
    return { state: "running" };
  }
  if (options.automatic) {
    const oldest = await env.DB.prepare(
      "SELECT MIN(synced_at) AS at FROM queue_snapshots WHERE automation_id=?",
    )
      .bind(a.id)
      .first<{ at: number | null }>();
    if (
      (oldest?.at && oldest.at > at - SYNC_FRESH) ||
      (last && last.planned_at > at - SYNC_FRESH)
    )
      return { state: "fresh" };
  }
  const requestId = options.requestId || id();
  const config = JSON.parse(a.applied_config || a.config);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status,detail,origin,batch_id) VALUES(?,?,'_sync','_sync',?,?,?,'pending','sync','sync','')",
  )
    .bind(
      requestId,
      a.id,
      a.applied_revision,
      last && last.planned_at >= at ? last.planned_at + 1 : at,
      localDay(at, config.timeZone || "UTC"),
    )
    .run();
  const result = await dispatchDue(env, a);
  const job = await env.DB.prepare(
    "SELECT status FROM schedule_jobs WHERE id=?",
  )
    .bind(requestId)
    .first<{ status: string }>();
  // Still waiting its turn behind another run counts as running.
  if (
    result.started ||
    job?.status !== "pending" ||
    !result.reason ||
    result.reason.startsWith("Another run")
  )
    return { state: "running" };
  await env.DB.prepare(
    "UPDATE schedule_jobs SET status='missed',detail=? WHERE id=? AND status='pending'",
  )
    .bind(result.reason, requestId)
    .run();
  return { state: "failed", reason: result.reason };
}
export const dispatcher = new Hono<AppEnv>();
dispatcher.post("/tick", async (c) => {
  if (
    !c.env.DISPATCH_KEY ||
    (await hash(c.req.header("Authorization") || "")) !==
      (await hash(`Bearer ${c.env.DISPATCH_KEY}`))
  )
    return c.notFound();
  return c.json(await tick(c.env));
});
export const scheduleCallbacks = new Hono<AppEnv>();
scheduleCallbacks.use("/:id/:token/*", async (c, next) => {
  const a = await c.env.DB.prepare(
    "SELECT * FROM automations WHERE id=? AND callback_hash=? AND archived_at IS NULL AND user_id IN(SELECT id FROM users WHERE status='active')",
  )
    .bind(c.req.param("id"), await hash(c.req.param("token")!))
    .first<ScheduledAutomation>();
  if (!a) return c.notFound();
  c.set("scheduled" as any, a);
  await next();
});
const current = (c: any) => c.get("scheduled") as ScheduledAutomation;
scheduleCallbacks.post("/:id/:token/claim", async (c) => {
  const a = current(c),
    at = now();
  if (!a.scheduler_enabled || !["running", "paused"].includes(a.status))
    return c.json({ jobs: [], commands: [] });
  const token = randomToken();
  const jobs = (
    await c.env.DB.prepare(
      "UPDATE schedule_jobs SET status='claimed',lease_token=? WHERE automation_id=? AND status='dispatched' AND schedule_revision=? AND planned_at>=? AND (?='running' OR account_id='_sync') RETURNING id,account_id,account_name",
    )
      .bind(
        token,
        a.id,
        a.applied_revision,
        at - LATE_WINDOW - RUN_LIMIT,
        a.status,
      )
      .all<any>()
  ).results;
  const commands = (
    await c.env.DB.prepare(
      "UPDATE queue_commands SET status='processing',started_at=? WHERE id IN(SELECT id FROM queue_commands WHERE automation_id=? AND status='pending' ORDER BY created_at LIMIT 50) RETURNING id,account_id,pin_id,expected,patch",
    )
      .bind(now(), a.id)
      .all<any>()
  ).results;
  return c.json({
    jobs: jobs.map((j) => ({
      id: j.id,
      accountId: j.account_id,
      name: j.account_name,
      token,
    })),
    commands: commands.map((cmd) => ({
      ...cmd,
      expected: JSON.parse(cmd.expected),
      patch: JSON.parse(cmd.patch),
    })),
  });
});
scheduleCallbacks.post("/:id/:token/authorize", async (c) => {
  const a = current(c),
    { id: jobId, token } = z
      .object({ id: z.uuid(), token: z.string().max(100) })
      .parse(await c.req.json());
  if (a.status !== "running" || !a.scheduler_enabled)
    return c.json({ allowed: false });
  const job = await c.env.DB.prepare(
    "UPDATE schedule_jobs SET status='started',started_at=? WHERE id=? AND automation_id=? AND status='claimed' AND lease_token=? AND schedule_revision=? RETURNING id,account_id,local_day,batch_id,origin",
  )
    .bind(now(), jobId, a.id, token, a.applied_revision)
    .first();
  let dailyCap: number | undefined;
  let batchPolicy: any = null;
  if (job && (a as any).batch_schedule_enabled) {
    const policies = await batchPolicies(c.env, a),
      policy = policies.find((p: any) => p.accountId === job.account_id);
    if (policy) {
      const chosen =
        job.batch_id &&
        policy.overrides.find((o: any) => o.batchId === job.batch_id);
      dailyCap = chosen
        ? chosen.pinsPerDay
        : JSON.parse(a.applied_config || a.config).accounts.find(
            (p: any) => p.id === job.account_id,
          )?.legacyDailyCap ||
          JSON.parse(a.applied_config || a.config).accounts.find(
            (p: any) => p.id === job.account_id,
          )?.pinsPerDay;
      batchPolicy = {
        batchId: job.batch_id || "",
        excludedBatches: policy.overrides.map((p: any) => p.batchId),
      };
    }
  }
  if (job && !batchPolicy && (a as any).day_slots_enabled) {
    const config = JSON.parse(a.applied_config || a.config),
      account = config.accounts.find((p: any) => p.id === job.account_id);
    if (account) {
      const count = await c.env.DB.prepare(
        "SELECT COUNT(*) AS n FROM schedule_jobs WHERE automation_id=? AND +account_id=? AND local_day=? AND status NOT IN('cancelled','missed','skipped') AND origin='scheduled'",
      )
        .bind(a.id, job.account_id, job.local_day)
        .first<any>();
      dailyCap = Math.min(
        1440,
        Math.max(account.legacyDailyCap || account.pinsPerDay, count.n),
      );
    }
  }
  return c.json({
    allowed: Boolean(job),
    ...(dailyCap ? { dailyCap } : {}),
    ...(batchPolicy ? { batchPolicy } : {}),
  });
});
scheduleCallbacks.post("/:id/:token/finish", async (c) => {
  const a = current(c),
    body = z
      .object({
        id: z.uuid(),
        token: z.string().max(100),
        outcome: z.string().max(300),
      })
      .parse(await c.req.json());
  // Pinterest did not answer: the engine put the pin back in the queue.
  // Any other failure is safe to repeat only while the slot is still "claimed":
  // the engine had not asked for permission to post, so nothing was published.
  const retry =
    body.outcome === "pinterest problem"
      ? {
          from: "'started','claimed'",
          detail: "Pinterest did not answer. Trying again.",
        }
      : body.outcome === "error"
        ? {
            from: "'claimed'",
            detail: "The run failed before posting. Trying again.",
          }
        : null;
  if (retry) {
    const again = await c.env.DB.prepare(
      `UPDATE schedule_jobs SET status='pending',lease_token=NULL,remote_run_id=NULL,started_at=?,detail=? WHERE id=? AND automation_id=? AND lease_token=? AND status IN(${retry.from}) AND attempts<${MAX_STARTS} AND planned_at>=?`,
    )
      .bind(now(), retry.detail, body.id, a.id, body.token, now() - LATE_WINDOW)
      .run();
    if (again.meta.changes) return c.json({ ok: true });
  }
  await c.env.DB.prepare(
    "UPDATE schedule_jobs SET status=?,finished_at=?,detail=? WHERE id=? AND automation_id=? AND lease_token=? AND status IN('started','claimed')",
  )
    .bind(
      body.outcome === "published"
        ? "completed"
        : body.outcome.includes("review") || body.outcome === "error"
          ? "review"
          : "finished",
      now(),
      body.outcome,
      body.id,
      a.id,
      body.token,
    )
    .run();
  return c.json({ ok: true });
});
const pinSchema = z.object({
  id: z.string().max(100),
  status: z.enum([
    "Draft",
    "Ready",
    "Posting",
    "Done",
    "Error",
    "Needs review",
    "Skip",
    "Unknown",
  ]),
  title: z.string().max(500),
  description: z.string().max(3000),
  link: z.string().max(2048),
  media: z.string().max(2000),
  board: z.string().max(300),
  batch: z.string().max(100),
  pinUrl: z.string().max(300),
  keywords: z.string().max(800).optional(),
  postedAt: z.string().max(100),
  rowNumber: z.number().int().min(2).max(10001).optional(),
  publishAfter: z.string().max(100).nullable().optional(),
  productPaused: z.boolean().optional(),
  error: z.string().max(1000),
});
scheduleCallbacks.post("/:id/:token/snapshot", async (c) => {
  const a = current(c),
    body = z
      .object({
        accounts: z
          .array(
            z.object({
              name: z.string().max(80),
              complete: z.boolean(),
              counts: z.record(z.string(), z.number().int().nonnegative()),
              batchReady: z
                .record(z.string().max(100), z.number().int().min(0).max(5000))
                .optional(),
              pins: z.array(pinSchema).max(500),
              health: z.string().max(300).optional(),
              lastRun: z.string().max(100).optional(),
              lastPost: z.string().max(100).optional(),
            }),
          )
          .max(20),
        commands: z
          .array(
            z.object({
              id: z.uuid(),
              ok: z.boolean(),
              detail: z.string().max(300),
            }),
          )
          .max(50)
          .default([]),
      })
      .parse(await c.req.json());
  const config = JSON.parse(a.applied_config || a.config);
  const writes = [];
  for (const data of body.accounts) {
    const account = config.accounts.find((x: any) => x.name === data.name);
    if (!account) continue;
    writes.push(
      c.env.DB.prepare(
        "INSERT INTO queue_snapshots VALUES(?,?,?,?,?) ON CONFLICT(automation_id,account_id) DO UPDATE SET data=excluded.data,synced_at=excluded.synced_at,complete=excluded.complete",
      ).bind(
        a.id,
        account.id,
        JSON.stringify(data),
        now(),
        data.complete ? 1 : 0,
      ),
    );
  }
  for (const cmd of body.commands)
    writes.push(
      c.env.DB.prepare(
        "UPDATE queue_commands SET status=?,finished_at=?,detail=? WHERE id=? AND automation_id=? AND status='processing'",
      ).bind(cmd.ok ? "applied" : "conflict", now(), cmd.detail, cmd.id, a.id),
    );
  if (writes.length) await c.env.DB.batch(writes);
  if (a.scheduler_enabled && ["running", "paused"].includes(a.status))
    await ensurePlan(c.env, a);
  // Tell the flow which small pictures are missing. It sends them when it is done.
  const pictures: Record<string, string[]> = {};
  for (const data of body.accounts) {
    const account = config.accounts.find((x: any) => x.name === data.name);
    if (account)
      pictures[data.name] = await wantedPictures(
        c.env,
        a.id,
        account.id,
        data.pins,
      ).catch(() => []);
  }
  return c.json({ ok: true, pictures });
});
scheduleCallbacks.post("/:id/:token/picture", async (c) => {
  const a = current(c),
    body = pictureSchema.parse(await c.req.json());
  const account = JSON.parse(a.applied_config || a.config).accounts.find(
    (x: any) => x.name === body.account,
  );
  if (!account) return c.notFound();
  return c.json({ saved: await savePicture(c.env, a.id, account.id, body) });
});
export const queue = new Hono<AppEnv>();
// An open page asks this often, so it reads almost nothing: when was the Sheet last read.
queue.get("/:id/queue/latest", async (c) => {
  const a = await owned(c);
  const latest = await c.env.DB.prepare(
    "SELECT MAX(synced_at) AS at FROM queue_snapshots WHERE automation_id=?",
  )
    .bind(a.id)
    .first<{ at: number | null }>();
  return c.json({ syncedAt: latest?.at || 0 });
});
queue.get("/:id/queue", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  if (a.scheduler_enabled && ["running", "paused"].includes(a.status))
    await ensurePlan(c.env, a);
  const config = JSON.parse(a.applied_config || a.config),
    today = localDay(now(), config.timeZone || "UTC"),
    day = c.req.query("day") || today;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day + "T12:00:00Z")) ||
    new Date(day + "T12:00:00Z").toISOString().slice(0, 10) !== day ||
    day < nextDay(today, -30) ||
    day > nextDay(today, 30)
  )
    throw new PublicError("day", "Choose a date within 30 days of today.");
  if (
    a.scheduler_enabled &&
    day >= today &&
    ["running", "paused"].includes(a.status)
  )
    await ensurePlan(c.env, a, now(), day);
  const daySlots = (
    await c.env.DB.prepare(
      "SELECT id,account_id,planned_at,status,detail,origin FROM schedule_jobs WHERE automation_id=? AND local_day=? AND account_id<>'_sync' ORDER BY planned_at",
    )
      .bind(a.id, day)
      .all()
  ).results;
  const snapshots = (
    await c.env.DB.prepare(
      "SELECT * FROM queue_snapshots WHERE automation_id=?",
    )
      .bind(a.id)
      .all<any>()
  ).results;
  const schedule = (
    await c.env.DB.prepare(
      "SELECT id,account_id,planned_at,status,detail,batch_id FROM schedule_jobs WHERE automation_id=? AND planned_at>=? AND ((planned_at>=? AND status='pending') OR status='review') ORDER BY planned_at LIMIT 300",
    )
      .bind(a.id, now() - 3 * 86400, now())
      .all()
  ).results;
  const commands = (
    await c.env.DB.prepare(
      "SELECT id,pin_id,status,detail FROM queue_commands WHERE automation_id=? ORDER BY created_at DESC LIMIT 100",
    )
      .bind(a.id)
      .all()
  ).results;
  const recent = (
    await c.env.DB.prepare(
      "SELECT id,account_id,planned_at,status,detail,started_at,finished_at FROM schedule_jobs WHERE automation_id=? AND planned_at>=? AND status NOT IN('pending','skipped') ORDER BY planned_at DESC LIMIT 60",
    )
      .bind(a.id, now() - 3 * 86400)
      .all()
  ).results;
  const last = await lastSlots(c.env, [a.id]);
  const sync = await c.env.DB.prepare(
    "SELECT status,detail,planned_at,finished_at FROM schedule_jobs WHERE automation_id=? AND account_id='_sync' AND planned_at>=? ORDER BY planned_at DESC LIMIT 1",
  )
    .bind(a.id, now() - PRESS_WINDOW)
    .first<any>();
  return c.json({
    status: a.status,
    errorCode: (a as any).error_code,
    health: Object.fromEntries(
      (config.accounts || []).map((p: any) => {
        const snap = snapshots.find((x) => x.account_id === p.id);
        return [
          p.id,
          postingHealth({
            status: a.status,
            errorCode: (a as any).error_code,
            on: Boolean(p.on),
            ready: snap ? JSON.parse(snap.data).counts?.Ready || 0 : 0,
            last: last(a.id, p.id),
          }),
        ];
      }),
    ),
    sync: sync
      ? {
          state: ["pending", "dispatched", "claimed", "started"].includes(
            sync.status,
          )
            ? "running"
            : sync.status === "finished"
              ? "done"
              : "failed",
          reason: plainReason(sync.detail),
          at: sync.planned_at,
        }
      : null,
    schedulerEnabled: Boolean(a.scheduler_enabled),
    daySlotsEnabled: Boolean((a as any).day_slots_enabled),
    batchSchedules: await batchPolicies(c.env, a),
    day,
    daySlots,
    recent,
    snapshots: snapshots.map((s) => ({
      accountId: s.account_id,
      ...JSON.parse(s.data),
      syncedAt: s.synced_at,
      complete: Boolean(s.complete),
    })),
    schedule,
    commands,
  });
});
queue.put("/:id/accounts/:accountId/batch-schedule", async (c) => {
  const a = await owned(c),
    accountId = c.req.param("accountId");
  if (a.operation_id || !["running", "paused"].includes(a.status))
    throw new PublicError(
      "busy",
      "Wait for the current update to finish.",
      409,
    );
  const body = z
    .object({
      batchId: z.string().trim().min(1).max(100),
      posting: batchPostingSchema.nullable(),
    })
    .parse(await c.req.json());
  const config = JSON.parse(a.applied_config || a.config);
  if (!config.accounts.some((p: any) => p.id === accountId))
    return c.notFound();
  const snap = await c.env.DB.prepare(
    "SELECT data FROM queue_snapshots WHERE automation_id=? AND account_id=?",
  )
    .bind(a.id, accountId)
    .first<any>();
  const known = await c.env.DB.prepare(
    "SELECT id FROM batches WHERE automation_id=? AND account_id=? AND id=?",
  )
    .bind(a.id, accountId, body.batchId)
    .first();
  if (
    !known &&
    !JSON.parse(snap?.data || '{"pins":[]}').pins.some(
      (p: any) => p.batch === body.batchId,
    )
  )
    throw new PublicError(
      "batch",
      "Sync the queue and choose a saved batch.",
      409,
    );
  if (body.posting)
    await saveBatchSchedule(c.env, a.id, accountId, body.batchId, body.posting);
  else
    await c.env.DB.prepare(
      "DELETE FROM batch_schedules WHERE automation_id=? AND account_id=? AND batch_id=?",
    )
      .bind(a.id, accountId, body.batchId)
      .run();
  await ensurePlan(c.env, a as ScheduledAutomation);
  return c.json({
    saved: true,
    needsUpdate: Boolean(body.posting && !(a as any).batch_schedule_enabled),
  });
});
queue.post("/:id/queue/schedule", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  const body = z
    .object({
      requestId: z.uuid(),
      accountId: z.string().max(80),
      time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    })
    .parse(await c.req.json());
  if (!(a as any).day_slots_enabled)
    throw new PublicError(
      "day_update",
      "Update this automation once to enable extra day slots.",
      409,
    );
  if (
    !a.scheduler_enabled ||
    !["running", "paused"].includes(a.status) ||
    a.operation_id
  )
    throw new PublicError(
      "schedule_busy",
      "Finish the current update before adding a time.",
      409,
    );
  const config = JSON.parse(a.applied_config || a.config),
    account = config.accounts.find((p: any) => p.id === body.accountId);
  if (!account)
    throw new PublicError(
      "account",
      "Choose an account from this automation.",
      404,
    );
  const [day, clock] = body.time.split("T"),
    [h, m] = clock.split(":").map(Number);
  if (
    h > 23 ||
    m > 59 ||
    !Number.isFinite(Date.parse(day + "T12:00:00Z")) ||
    new Date(day + "T12:00:00Z").toISOString().slice(0, 10) !== day
  )
    throw new PublicError("time", "Choose a valid date and time.");
  const target = utcFor(day, h * 60 + m, config.timeZone);
  const existing = await c.env.DB.prepare(
    "SELECT id,automation_id,account_id,planned_at,status FROM schedule_jobs WHERE id=?",
  )
    .bind(body.requestId)
    .first<any>();
  if (existing) {
    if (
      existing.automation_id !== a.id ||
      existing.account_id !== body.accountId ||
      existing.status === "cancelled" ||
      existing.planned_at !== target
    )
      throw new PublicError(
        "conflict",
        "Refresh before adding another time.",
        409,
      );
    return c.json({ saved: true });
  }
  if (target === null || target < now() + 60 || target > now() + 30 * 86400)
    throw new PublicError(
      "time",
      "Choose a future time, at least one minute away and within 30 days.",
    );
  await ensurePlan(c.env, a, now(), day);
  const gap = Math.max(1, account.schedule?.minSpacing || 1) * 60;
  await rateLimit(c, `day-add:${a.id}`, 30, 600);
  const result = await c.env.DB.batch([
    c.env.DB.prepare(
      "DELETE FROM schedule_jobs WHERE automation_id=? AND account_id=? AND planned_at=? AND status='cancelled'",
    ).bind(a.id, body.accountId, target),
    c.env.DB.prepare(
      "INSERT INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status,detail) SELECT ?,?,?,?,?,?,?,'pending','Added for this day' WHERE EXISTS(SELECT 1 FROM automations WHERE id=? AND applied_revision=? AND operation_id IS NULL AND status IN('running','paused')) AND NOT EXISTS(SELECT 1 FROM schedule_jobs WHERE automation_id=? AND account_id=? AND status NOT IN('cancelled','missed','skipped') AND ABS(planned_at-?)<?) ON CONFLICT(id) DO NOTHING RETURNING id",
    ).bind(
      body.requestId,
      a.id,
      body.accountId,
      account.name,
      a.applied_revision,
      target,
      day,
      a.id,
      a.applied_revision,
      a.id,
      body.accountId,
      target,
      gap,
    ),
  ]);
  if (!result[1].results.length) {
    const repeated = await c.env.DB.prepare(
      "SELECT id FROM schedule_jobs WHERE id=? AND automation_id=? AND account_id=? AND planned_at=?",
    )
      .bind(body.requestId, a.id, body.accountId, target)
      .first();
    if (repeated) return c.json({ saved: true, plannedAt: target });
    throw new PublicError(
      "slot_spacing",
      "This time conflicts with another slot or the schedule changed. Choose another minute or refresh.",
      409,
    );
  }
  return c.json({ saved: true, plannedAt: target });
});
queue.delete("/:id/queue/schedule/:jobId", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  const body = z
    .object({ expectedAt: z.number().int().positive() })
    .parse(await c.req.json());
  if (
    !a.scheduler_enabled ||
    a.operation_id ||
    !["running", "paused"].includes(a.status)
  )
    throw new PublicError(
      "schedule_busy",
      "Finish the current update before removing a time.",
      409,
    );
  const changed = c.env.DB.prepare(
    "UPDATE schedule_jobs SET status='cancelled',detail='Removed from this day' WHERE id=? AND automation_id=? AND status='pending' AND planned_at=? AND planned_at>? AND schedule_revision=? AND EXISTS(SELECT 1 FROM automations WHERE id=? AND applied_revision=? AND operation_id IS NULL AND status IN('running','paused')) RETURNING id",
  ).bind(
    c.req.param("jobId"),
    a.id,
    body.expectedAt,
    now(),
    a.applied_revision,
    a.id,
    a.applied_revision,
  );
  const edits = await c.env.DB.batch([
    changed,
    rememberSlotEdit(c.env, a.id, c.req.param("jobId")),
  ]);
  const result = edits[0].results[0];
  if (!result)
    throw new PublicError(
      "slot_changed",
      "This slot changed or started. Refresh the queue.",
      409,
    );
  return c.json({ saved: true });
});
queue.post("/:id/queue/schedule/:jobId", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  const body = z
    .object({
      expectedAt: z.number().int().positive(),
      time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    })
    .parse(await c.req.json());
  if (
    !a.scheduler_enabled ||
    !["running", "paused"].includes(a.status) ||
    a.operation_id
  )
    throw new PublicError(
      "schedule_busy",
      "Finish the current schedule update before moving this slot.",
      409,
    );
  const job = await c.env.DB.prepare(
    "SELECT * FROM schedule_jobs WHERE id=? AND automation_id=?",
  )
    .bind(c.req.param("jobId"), a.id)
    .first<any>();
  if (!job)
    throw new PublicError("not_found", "This posting slot was not found.", 404);
  if (
    job.status !== "pending" ||
    job.planned_at !== body.expectedAt ||
    job.schedule_revision !== a.applied_revision ||
    job.planned_at <= now()
  )
    throw new PublicError(
      "slot_changed",
      "This slot already changed or started. Refresh the queue.",
      409,
    );
  const config = JSON.parse(a.applied_config || a.config),
    account = config.accounts.find((p: any) => p.id === job.account_id);
  if (!account)
    throw new PublicError(
      "account",
      "This account changed. Refresh its queue.",
      409,
    );
  const [day, clock] = body.time.split("T"),
    [hour, minute] = clock.split(":").map(Number);
  if (
    hour > 23 ||
    minute > 59 ||
    !Number.isFinite(Date.parse(day + "T12:00:00Z")) ||
    new Date(day + "T12:00:00Z").toISOString().slice(0, 10) !== day
  )
    throw new PublicError("time", "Choose a valid date and time.");
  const target = utcFor(day, hour * 60 + minute, config.timeZone);
  if (target === null || target < now() + 60 || target > now() + 31 * 86400)
    throw new PublicError(
      "time",
      "Choose a future time, at least one minute away and within 31 days.",
    );
  const gap = Math.max(1, account.schedule?.minSpacing || 1) * 60;
  const conflict = await c.env.DB.prepare(
    "SELECT id FROM schedule_jobs WHERE automation_id=? AND account_id=? AND id<>? AND status NOT IN('cancelled','missed','skipped') AND ABS(planned_at-?)<? LIMIT 1",
  )
    .bind(a.id, job.account_id, job.id, target, gap)
    .first();
  if (conflict)
    throw new PublicError(
      "slot_spacing",
      "This time is too close to another saved posting slot. Choose a different minute.",
      409,
    );
  if (day !== localDay(job.planned_at, config.timeZone))
    throw new PublicError(
      "slot_day",
      "Choose another time on this slot's day. Use Posting schedule for daily changes.",
      409,
    );
  await rateLimit(c, `move-slot:${a.id}`, 30, 600);
  const guard =
    "EXISTS(SELECT 1 FROM schedule_jobs j JOIN automations a ON a.id=j.automation_id WHERE j.id=? AND j.automation_id=? AND j.planned_at=? AND j.status='pending' AND j.planned_at>unixepoch() AND j.schedule_revision=a.applied_revision AND a.operation_id IS NULL AND a.status IN('running','paused'))";
  const result = await c.env.DB.batch([
    c.env.DB.prepare(
      "DELETE FROM schedule_jobs WHERE automation_id=? AND account_id=? AND planned_at=? AND status='cancelled' AND " +
        guard,
    ).bind(a.id, job.account_id, target, job.id, a.id, body.expectedAt),
    c.env.DB.prepare(
      "UPDATE schedule_jobs SET planned_at=?,local_day=?,detail=? WHERE id=? AND automation_id=? AND planned_at=? AND status='pending' AND schedule_revision=? AND " +
        guard +
        " AND NOT EXISTS(SELECT 1 FROM schedule_jobs other WHERE other.automation_id=? AND other.account_id=? AND other.id<>? AND other.status NOT IN('cancelled','missed','skipped') AND ABS(other.planned_at-?)<?) RETURNING id",
    ).bind(
      target,
      day,
      `Moved from ${job.planned_at}`,
      job.id,
      a.id,
      body.expectedAt,
      a.applied_revision,
      job.id,
      a.id,
      body.expectedAt,
      a.id,
      job.account_id,
      job.id,
      target,
      gap,
    ),
    rememberSlotEdit(c.env, a.id, job.id),
  ]);
  if (!result[1].results.length)
    throw new PublicError(
      "slot_changed",
      "This slot already changed or started. Refresh the queue.",
      409,
    );
  return c.json({ saved: true, plannedAt: target });
});
queue.post("/:id/queue/run", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  if (!a.scheduler_enabled)
    throw new PublicError(
      "schedule_update",
      "Update this automation to enable the new scheduling and queue controls.",
      409,
    );

  const body = z
    .object({
      requestId: z.uuid(),
      accountId: z.string().max(80),
      sync: z.boolean().default(false),
      automatic: z.boolean().default(false),
    })
    .parse(await c.req.json());
  if (a.status !== "running" && !(body.sync && a.status === "paused"))
    throw new PublicError(
      "paused",
      "Resume the automation before publishing.",
      409,
    );
  const config = JSON.parse(a.applied_config || a.config),
    account = config.accounts.find((x: any) => x.id === body.accountId && x.on);
  if (!account && !body.sync)
    throw new PublicError("account", "Choose an active Pinterest account.");
  if (body.sync) {
    if (!body.automatic) await rateLimit(c, `sync:${a.id}`, 10, 300);
    const result = await requestSync(c.env, a, {
      requestId: body.requestId,
      automatic: body.automatic,
    });
    if (result.state === "failed" && !body.automatic)
      throw new PublicError("not_started", result.reason!, 409);
    return c.json({ accepted: result.state === "running", ...result }, 202);
  }
  await rateLimit(c, `manual:${a.id}`, 6, 300);
  const at = now();
  const policy = (await batchPolicies(c.env, a)).find(
    (p: any) => p.accountId === body.accountId,
  );
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status,detail,origin,batch_id) VALUES(?,?,?,?,?,?,?,'pending',?,?,?)",
  )
    .bind(
      body.requestId,
      a.id,
      account.id,
      account.name,
      a.applied_revision,
      at,
      localDay(at, config.timeZone),
      "manual",
      "manual",
      policy?.batchId || "",
    )
    .run();
  const result = await dispatchDue(c.env, a);
  const state = await c.env.DB.prepare(
    "SELECT status FROM schedule_jobs WHERE id=?",
  )
    .bind(body.requestId)
    .first<{ status: string }>();
  // Refused outright: say why, and do not let this press go off by surprise later.
  if (
    !result.started &&
    result.reason &&
    state?.status === "pending" &&
    !result.reason.startsWith("Another run")
  ) {
    await c.env.DB.prepare(
      "UPDATE schedule_jobs SET status='missed',detail=? WHERE id=? AND status='pending'",
    )
      .bind(result.reason, body.requestId)
      .run();
    throw new PublicError("not_started", result.reason, 409);
  }
  return c.json(
    { accepted: true, ...(result.reason ? { message: result.reason } : {}) },
    202,
  );
});
queue.post("/:id/queue/commands", async (c) => {
  const a = (await owned(c)) as ScheduledAutomation;
  if (!a.scheduler_enabled)
    throw new PublicError(
      "schedule_update",
      "Update this automation first.",
      409,
    );
  const body = z
    .object({
      requestId: z.uuid(),
      accountId: z.string().max(80),
      pinId: z.string().min(1).max(100),
      patch: z.object({
        status: z.enum(["Draft", "Ready", "Skip"]).optional(),
        title: z.string().trim().min(1).max(100).optional(),
        description: z.string().max(800).optional(),
        link: z.string().max(2048).optional(),
      }),
    })
    .parse(await c.req.json());
  const snap = await c.env.DB.prepare(
    "SELECT data,synced_at FROM queue_snapshots WHERE automation_id=? AND account_id=?",
  )
    .bind(a.id, body.accountId)
    .first<any>();
  if (!snap || snap.synced_at < now() - 900)
    throw new PublicError(
      "stale_queue",
      "Refresh the queue before changing a pin.",
      409,
    );
  const pin = JSON.parse(snap.data).pins.find((p: any) => p.id === body.pinId);
  if (!pin || ["Posting", "Done"].includes(pin.status) || pin.pinUrl)
    throw new PublicError(
      "pin",
      "Only unposted pins can be changed here.",
      409,
    );
  if (!Object.keys(body.patch).length)
    throw new PublicError("empty", "There are no changes to save.");
  await rateLimit(c, `queue-edit:${a.id}`, 30, 600);
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO queue_commands(id,automation_id,account_id,pin_id,expected,patch,created_at) VALUES(?,?,?,?,?,?,?)",
  )
    .bind(
      body.requestId,
      a.id,
      body.accountId,
      body.pinId,
      JSON.stringify(pin),
      JSON.stringify(body.patch),
      now(),
    )
    .run();
  return c.json(
    {
      accepted: true,
      message:
        "Saved for the next sync. Refresh the queue to apply and confirm.",
    },
    202,
  );
});
