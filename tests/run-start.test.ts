import { env } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import app from "../server/app";
import { scheduleSchema } from "../server/schedule-plan";
import { dispatchAutomation, ensurePlan, tick } from "../server/scheduler";
import { encrypt, hash, now } from "../server/security";
const origin = "http://localhost:8788";
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const login = await app.request(
    origin + "/auth/dev",
    {
      method: "POST",
      headers: { Origin: origin },
      body: JSON.stringify({ account: "member-a" }),
    },
    env,
  );
  const cookie = login.headers.get("Set-Cookie")!.split(";")[0];
  const me = (await (
    await app.request(origin + "/api/me", { headers: { Cookie: cookie } }, env)
  ).json()) as any;
  const request = (path: string, method = "GET", body?: unknown) =>
    app.request(
      origin + path,
      {
        method,
        headers: {
          Cookie: cookie,
          Origin: origin,
          "X-CSRF-Token": me.csrf,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
  const { automation } = (await (
    await request("/api/automations", "POST", { name: "Crochet" })
  ).json()) as any;
  const config = JSON.stringify({
    timeZone: "UTC",
    accounts: [
      {
        id: "profile",
        name: "profile",
        username: "testprofile",
        on: true,
        pinsPerDay: 1,
        hours: [9],
        schedule: scheduleSchema.parse({}),
      },
    ],
  });
  const integration = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO integrations VALUES(?,?,?,?,?,?)")
    .bind(
      integration,
      me.user.id,
      await encrypt(env, "private-key", me.user.id),
      "project",
      "Workspace",
      now(),
    )
    .run();
  await env.DB.prepare(
    "UPDATE automations SET config=?,applied_config=?,revision=2,applied_revision=2,scheduler_enabled=1,batch_schedule_enabled=1,status='running',flow_id='flow',flow_version_id='version',seed_run_id='first-run',integration_id=?,callback_hash=? WHERE id=?",
  )
    .bind(
      config,
      config,
      integration,
      await hash("private-callback"),
      automation.id,
    )
    .run();
  const fresh = () =>
    env.DB.prepare("SELECT * FROM automations WHERE id=?")
      .bind(automation.id)
      .first<any>();
  const job = async (at = now(), extra: Record<string, unknown> = {}) => {
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status,started_at,lease_token) VALUES(?,?,?,'profile',2,?,'2026-12-07',?,?,?)",
    )
      .bind(
        id,
        automation.id,
        "profile",
        at,
        extra.status ?? "pending",
        extra.started_at ?? null,
        extra.lease_token ?? null,
      )
      .run();
    return id;
  };
  const read = (id: string) =>
    env.DB.prepare("SELECT * FROM schedule_jobs WHERE id=?")
      .bind(id)
      .first<any>();
  const callback = (path: string, body: unknown = {}) =>
    app.request(
      origin + `/api/execute/${automation.id}/private-callback/${path}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      env,
    );
  return { id: automation.id, cookie, request, fresh, job, read, callback };
}
// A stand-in for Activepieces that forgets runs after 30 days, like the real one.
function provider(options: {
  runs?: { id: string; status?: string; ageDays?: number }[];
  published?: string;
  draft?: string;
  status?: string;
  retry?: (runId: string) => Response | Promise<Response> | undefined;
}) {
  const calls: string[] = [];
  const runs = options.runs || [];
  vi.stubGlobal("fetch", async (input: any, init: any = {}) => {
    const url = new URL(String(input)),
      retry = url.pathname.match(/\/flow-runs\/([^/]+)\/retry$/);
    calls.push(
      `${init.method || "GET"} ${url.pathname.replace("/api/v1", "")}`,
    );
    if (retry) {
      const custom = await options.retry?.(retry[1]);
      if (custom) return custom;
      const run = runs.find((r) => r.id === retry[1]);
      if (!run)
        return Response.json({ code: "ENTITY_NOT_FOUND" }, { status: 404 });
      if ((run.ageDays || 0) > 30)
        return Response.json(
          { code: "FLOW_RUN_RETRY_OUTSIDE_RETENTION" },
          { status: 410 },
        );
      return Response.json({ id: `started-from-${run.id}` });
    }
    if (url.pathname.endsWith("/flow-runs"))
      return Response.json({
        data: runs
          .filter((r) => (r.ageDays || 0) <= 30)
          .map((r) => ({
            id: r.id,
            flowId: "flow",
            status: r.status || "SUCCEEDED",
            environment: "PRODUCTION",
            created: new Date(
              Date.now() - (r.ageDays || 0) * 86400000,
            ).toISOString(),
          })),
      });
    return Response.json({
      id: "flow",
      status: options.status || "ENABLED",
      publishedVersionId: options.published || "version",
      version: { id: options.draft || options.published || "version" },
    });
  });
  return calls;
}
it("keeps posting after Activepieces deletes the first run, using a newer run", async () => {
  const { fresh, job, read } = await setup();
  const id = await job();
  provider({
    runs: [
      { id: "last-night", ageDays: 0.5 },
      { id: "first-run", ageDays: 31 },
    ],
  });
  expect(await dispatchAutomation(env, await fresh())).toBe(true);
  expect(await read(id)).toMatchObject({
    status: "dispatched",
    remote_run_id: "started-from-last-night",
  });
  expect((await fresh()).seed_run_id).toBe("last-night");
});
it("moves to a newer run before the saved one gets too old", async () => {
  const { fresh, job } = await setup();
  await env.DB.prepare("UPDATE automations SET seed_at=?")
    .bind(now() - 12 * 86400)
    .run();
  await job();
  const calls = provider({
    runs: [
      { id: "last-night", ageDays: 0.5 },
      { id: "first-run", ageDays: 12 },
    ],
  });
  expect(await dispatchAutomation(env, await fresh())).toBe(true);
  expect(calls).toContain("POST /flow-runs/last-night/retry");
  expect(calls).not.toContain("POST /flow-runs/first-run/retry");
});
it("keeps posting while an unpublished draft is open in the Activepieces editor", async () => {
  const { fresh, job, read } = await setup();
  const id = await job();
  provider({ draft: "someone-is-editing", runs: [{ id: "last-night" }] });
  expect(await dispatchAutomation(env, await fresh())).toBe(true);
  expect((await read(id)).status).toBe("dispatched");
  expect((await fresh()).status).toBe("running");
});
it("says why a post could not start and tries again instead of dropping it", async () => {
  const { fresh, job, read } = await setup();
  const id = await job();
  provider({
    runs: [{ id: "last-night" }],
    retry: () => Response.json({ code: "QUOTA_EXCEEDED" }, { status: 402 }),
  });
  expect(await dispatchAutomation(env, await fresh())).toBe(false);
  const waiting = await read(id);
  expect(waiting).toMatchObject({ status: "pending", attempts: 0 });
  expect(waiting.detail).toMatch(/credits/i);
  // The next minute does not hammer the service.
  const calls = provider({ runs: [{ id: "last-night" }] });
  expect(await dispatchAutomation(env, await fresh())).toBe(false);
  expect(calls).toEqual([]);
  await env.DB.prepare("UPDATE schedule_jobs SET started_at=?")
    .bind(now() - 301)
    .run();
  expect(await dispatchAutomation(env, await fresh())).toBe(true);
  expect((await read(id)).status).toBe("dispatched");
});
it("starts again after a lost answer without ever posting twice", async () => {
  const { fresh, job, read, callback } = await setup();
  const id = await job();
  let answers = 0;
  provider({
    runs: [{ id: "last-night" }],
    retry: () => {
      if (++answers === 1) throw Error("lost response");
      return undefined;
    },
  });
  expect(await dispatchAutomation(env, await fresh())).toBe(false);
  expect((await read(id)).status).toBe("dispatched");
  // Too early: the first run may still be starting.
  expect(await dispatchAutomation(env, await fresh())).toBe(false);
  expect(answers).toBe(1);
  await env.DB.prepare("UPDATE schedule_jobs SET started_at=?")
    .bind(now() - 200)
    .run();
  await tick(env);
  expect(answers).toBe(2);
  // Both runs are now alive. Only one can take the job.
  const claims = (await Promise.all(
    [callback("claim"), callback("claim")].map(async (r) => (await r).json()),
  )) as any[];
  expect(claims.reduce((n, c) => n + c.jobs.length, 0)).toBe(1);
});
it("posts late after a short outage, once, instead of losing the day", async () => {
  const { job, read } = await setup();
  const older = await job(now() - 7000),
    newer = await job(now() - 1800),
    tooOld = await job(now() - 4 * 3600);
  await env.DB.prepare(
    "UPDATE automations SET planned_through='2099-01-01'",
  ).run();
  provider({ runs: [{ id: "last-night" }] });
  await tick(env);
  expect((await read(newer)).status).toBe("dispatched");
  expect((await read(older)).status).toBe("missed");
  expect((await read(tooOld)).status).toBe("missed");
});
it("does not call Activepieces or lock the automation when nothing is due", async () => {
  const { fresh, job } = await setup();
  await job(now() + 3600);
  const calls = provider({ runs: [{ id: "last-night" }] });
  expect(await dispatchAutomation(env, await fresh())).toBe(false);
  expect(calls).toEqual([]);
});
it("recovers by itself from the old false change alarm", async () => {
  const { fresh } = await setup();
  await env.DB.prepare(
    "UPDATE automations SET status='problem',error_code='external_change'",
  ).run();
  provider({ draft: "someone-is-editing", runs: [{ id: "last-night" }] });
  await tick(env, Math.floor(now() / 600) * 600);
  expect(await fresh()).toMatchObject({ status: "running", error_code: null });
});
it("tells a person who presses Post now when nothing could start", async () => {
  const { id, request } = await setup();
  provider({
    runs: [{ id: "last-night" }],
    retry: () => Response.json({}, { status: 402 }),
  });
  const r = await request(`/api/automations/${id}/queue/run`, "POST", {
    requestId: crypto.randomUUID(),
    accountId: "profile",
  });
  expect(r.status).toBe(409);
  expect(((await r.json()) as any).message).toMatch(/credits/i);
});
it("gives a batch finished in the evening a time today when the window is still open", async () => {
  const { id, fresh } = await setup();
  const batch = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO batch_schedules VALUES(?,?,?,?,?,?)").bind(
      id,
      "profile",
      batch,
      1,
      JSON.stringify(scheduleSchema.parse({})),
      now(),
    ),
    env.DB.prepare("INSERT INTO queue_snapshots VALUES(?,?,?,?,1)").bind(
      id,
      "profile",
      JSON.stringify({
        counts: { Ready: 1 },
        batchReady: { [batch]: 1 },
        pins: [
          { id: "p", status: "Ready", batch, rowNumber: 2, publishAfter: "" },
        ],
      }),
      now(),
    ),
  ]);
  const evening = Date.parse("2030-01-10T20:30:00Z") / 1000;
  await ensurePlan(env, await fresh(), evening);
  const today = (
    await env.DB.prepare(
      "SELECT planned_at FROM schedule_jobs WHERE automation_id=? AND local_day='2030-01-10' AND status='pending'",
    )
      .bind(id)
      .all<any>()
  ).results;
  expect(today).toHaveLength(1);
  expect(today[0].planned_at).toBeGreaterThan(evening);
  expect(today[0].planned_at).toBeLessThanOrEqual(
    Date.parse("2030-01-10T21:00:00Z") / 1000,
  );
});
it("stops after three starts when the flow fails before posting", async () => {
  const { job, read } = await setup();
  await env.DB.prepare(
    "UPDATE automations SET planned_through='2099-01-01'",
  ).run();
  const id = await job();
  const calls = provider({ runs: [{ id: "last-night" }] });
  for (let i = 0; i < 5; i++) {
    await tick(env);
    await env.DB.prepare(
      "UPDATE schedule_jobs SET started_at=started_at-200",
    ).run();
  }
  expect(calls.filter((c) => c.endsWith("/retry"))).toHaveLength(3);
  const stopped = await read(id);
  expect(stopped.status).toBe("review");
  expect(stopped.detail).toMatch(/Google and Pinterest logins/);
});
it("puts a slot back in line when Pinterest did not answer", async () => {
  const { job, read, callback } = await setup();
  const id = await job(now(), {
    status: "started",
    started_at: now(),
    lease_token: "lease",
  });
  await callback("finish", {
    id,
    token: "lease",
    outcome: "pinterest problem",
  });
  expect(await read(id)).toMatchObject({
    status: "pending",
    lease_token: null,
  });
});
it("tries again after a short failure, but never once posting was allowed", async () => {
  const { job, read, callback } = await setup();
  const fail = async (status: string, attempts: number, offset: number) => {
    const id = await job(now() - offset, {
      status,
      started_at: now(),
      lease_token: "lease",
    });
    await env.DB.prepare("UPDATE schedule_jobs SET attempts=? WHERE id=?")
      .bind(attempts, id)
      .run();
    await callback("finish", { id, token: "lease", outcome: "error" });
    return read(id);
  };
  expect(await fail("claimed", 1, 0)).toMatchObject({
    status: "pending",
    lease_token: null,
    detail: "The run failed before posting. Trying again.",
  });
  // Permission to post was given, so the pin may be on Pinterest.
  expect(await fail("started", 1, 60)).toMatchObject({
    status: "review",
    detail: "error",
  });
  expect(await fail("claimed", 3, 120)).toMatchObject({
    status: "review",
    detail: "error",
  });
  expect(await fail("claimed", 1, 4 * 3600)).toMatchObject({
    status: "review",
    detail: "error",
  });
});
it("does not post a time that passed while the automation was paused", async () => {
  const { id, request, job, read } = await setup();
  await env.DB.prepare("UPDATE automations SET status='paused'").run();
  const slot = await job(now() - 600);
  provider({ runs: [{ id: "last-night" }] });
  expect(
    (await request(`/api/automations/${id}/resume`, "POST", {})).status,
  ).toBe(200);
  expect((await read(slot)).status).toBe("missed");
});
async function request37(setupResult: Awaited<ReturnType<typeof setup>>) {
  await env.DB.prepare(
    "UPDATE automations SET sheet_url='https://docs.google.com/spreadsheets/d/testsheet/edit'",
  ).run();
  const r = await setupResult.request(
    `/api/automations/${setupResult.id}/batches`,
    "POST",
    { accountId: "profile", sources: [{ kind: "free", count: 37 }] },
  );
  expect(r.status).toBe(200);
  const { batch } = (await r.json()) as any;
  return {
    batch,
    link: batch.prompt.match(/http\S+\/api\/batch-ready\/\S+/)![0] as string,
  };
}
const syncJobs = async () =>
  (
    await env.DB.prepare(
      "SELECT * FROM schedule_jobs WHERE account_id='_sync'",
    ).all<any>()
  ).results;
it("shows new pins as soon as the creator says they are Ready", async () => {
  const s = await setup();
  const { link } = await request37(s);
  const calls = provider({ runs: [{ id: "last-night" }] });
  const answer = await app.request(link, {}, env);
  expect(answer.status).toBe(200);
  expect(((await answer.json()) as any).ok).toBe(true);
  expect(await syncJobs()).toMatchObject([{ status: "dispatched" }]);
  // Opening the link again joins the read that is already running.
  await app.request(link, {}, env);
  expect(await syncJobs()).toHaveLength(1);
  expect(calls.filter((c) => c.endsWith("/retry"))).toHaveLength(1);
});
it("keeps the Ready link private, limited and harmless", async () => {
  const s = await setup();
  const { batch, link } = await request37(s);
  const calls = provider({ runs: [{ id: "last-night" }] });
  expect((await app.request(link.slice(0, -4) + "xxxx", {}, env)).status).toBe(
    404,
  );
  // A pin that is waiting for its own time must not be posted by the link.
  const slot = await s.job(now() + 3600);
  await app.request(link, {}, env);
  expect((await s.read(slot)).status).toBe("pending");
  await env.DB.prepare("UPDATE batches SET capability_expires=? WHERE id=?")
    .bind(now() - 7 * 86400, batch.id)
    .run();
  expect((await app.request(link, {}, env)).status).toBe(404);
  await env.DB.prepare("UPDATE batches SET capability_expires=? WHERE id=?")
    .bind(now() + 60, batch.id)
    .run();
  await env.DB.prepare("UPDATE users SET status='blocked'").run();
  expect((await app.request(link, {}, env)).status).toBe(404);
  await env.DB.prepare("UPDATE users SET status='active'").run();
  expect(calls.filter((c) => c.endsWith("/retry"))).toHaveLength(1);
});
it("reads the Sheet by itself when the page opens, but not again and again", async () => {
  const { id, request } = await setup();
  const calls = provider({ runs: [{ id: "last-night" }] });
  const open = async () =>
    (await (
      await request(`/api/automations/${id}/queue/run`, "POST", {
        requestId: crypto.randomUUID(),
        accountId: "profile",
        sync: true,
        automatic: true,
      })
    ).json()) as any;
  expect((await open()).state).toBe("running");
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE schedule_jobs SET status='finished' WHERE account_id='_sync'",
    ),
    env.DB.prepare("INSERT INTO queue_snapshots VALUES(?,?,?,?,1)").bind(
      id,
      "profile",
      JSON.stringify({ counts: { Ready: 37 }, pins: [] }),
      now(),
    ),
  ]);
  expect((await open()).state).toBe("fresh");
  expect(calls.filter((c) => c.endsWith("/retry"))).toHaveLength(1);
});
it("shows on the queue page why posting is stopped and what to press", async () => {
  const { id, request, job, fresh } = await setup();
  await env.DB.prepare("INSERT INTO queue_snapshots VALUES(?,?,?,?,1)")
    .bind(
      id,
      "profile",
      JSON.stringify({ counts: { Ready: 37 }, pins: [] }),
      now(),
    )
    .run();
  await job();
  provider({
    runs: [{ id: "last-night" }],
    retry: () => Response.json({}, { status: 402 }),
  });
  await dispatchAutomation(env, await fresh());
  const page = (await (
    await request(`/api/automations/${id}/queue`)
  ).json()) as any;
  expect(page.health.profile.detail).toMatch(/credits/i);
  expect(page.health.profile.level).not.toBe("ok");
  const home = (await (await request("/api/automations")).json()) as any;
  expect(JSON.stringify(home)).toMatch(/credits/i);
});
it("Run now works after Activepieces deleted the first run", async () => {
  const { id, request } = await setup();
  const calls = provider({
    runs: [
      { id: "last-night", ageDays: 0.5 },
      { id: "first-run", ageDays: 40 },
    ],
  });
  const r = await request(`/api/automations/${id}/run`, "POST", {
    requestId: crypto.randomUUID(),
  });
  expect(r.status).toBe(202);
  expect(calls).toContain("POST /flow-runs/last-night/retry");
});

it("reads the Sheet once more when pins arrive during a read", async () => {
  const s = await setup();
  const { link } = await request37(s);
  provider({ runs: [{ id: "last-night" }] });
  await app.request(link, {}, env);
  expect(((await (await s.callback("claim")).json()) as any).jobs).toHaveLength(
    1,
  );
  expect(((await (await app.request(link, {}, env)).json()) as any).ok).toBe(
    true,
  );
  expect((await syncJobs()).map((j) => j.status).sort()).toEqual([
    "claimed",
    "pending",
  ]);
});

it("posts at the next minute once a failure is over", async () => {
  const { id, fresh, job, read, request } = await setup();
  const slot = await job();
  provider({
    runs: [{ id: "last-night" }],
    retry: () => Response.json({}, { status: 402 }),
  });
  await dispatchAutomation(env, await fresh());
  expect((await read(slot)).started_at).not.toBeNull();
  // Credits are back and the member presses Refresh. The slot must not wait 5 minutes.
  const calls = provider({ runs: [{ id: "last-night" }] });
  const r = await request(`/api/automations/${id}/queue/run`, "POST", {
    requestId: crypto.randomUUID(),
    accountId: "profile",
    sync: true,
  });
  expect(r.status).toBe(202);
  expect(await read(slot)).toMatchObject({
    status: "pending",
    started_at: null,
    detail: null,
  });
  expect(calls.filter((c) => c.endsWith("/retry"))).toHaveLength(1);
});

// Counts what the database reads, the same number Cloudflare bills and limits.
function watched() {
  let read = 0;
  const raw = Symbol("raw");
  const count = (r: any) => {
    read += r.meta.rows_read;
    return r;
  };
  const watch = (statement: any): any => ({
    [raw]: statement,
    bind: (...v: any[]) => watch(statement.bind(...v)),
    all: async () => count(await statement.all()),
    run: async () => count(await statement.run()),
    first: async () => count(await statement.all()).results[0] ?? null,
  });
  const DB = {
    prepare: (sql: string) => watch(env.DB.prepare(sql)),
    batch: async (list: any[]) =>
      (await env.DB.batch(list.map((x) => x[raw]))).map(count),
  };
  return {
    env: { ...env, DB } as any,
    rows: async (work: () => Promise<unknown>) => {
      read = 0;
      await work();
      return read;
    },
  };
}
it("reads only a few rows for each minute and page, however many posts came before", async () => {
  const s = await setup();
  const old = now() - 40 * 86400;
  for (let part = 0; part < 20; part++)
    await env.DB.batch(
      Array.from({ length: 100 }, (_, i) =>
        env.DB.prepare(
          "INSERT INTO schedule_jobs(id,automation_id,account_id,account_name,schedule_revision,planned_at,local_day,status) VALUES(?,?,'profile','profile',2,?,'2026-01-01',?)",
        ).bind(
          crypto.randomUUID(),
          s.id,
          old + part * 100 + i,
          ["completed", "finished", "review", "missed"][i % 4],
        ),
      ),
    );
  provider({ runs: [{ id: "last-night" }] });
  const w = watched();
  const get = (path: string) => async () => {
    const r = await app.request(
      origin + path,
      { headers: { Cookie: s.cookie } },
      w.env,
    );
    expect(r.status).toBe(200);
  };
  // Nine more members, so a check that grows with every member shows up here.
  const first = (await s.fresh()) as Record<string, any>;
  for (let i = 1; i < 10; i++) {
    const copy: Record<string, any> = {
      ...first,
      id: crypto.randomUUID(),
      flow_id: `flow-${i}`,
      callback_hash: `callback-${i}`,
    };
    await env.DB.prepare(
      `INSERT INTO automations(${Object.keys(copy).join(",")}) VALUES(${Object.keys(copy).map(() => "?")})`,
    )
      .bind(...Object.values(copy))
      .run();
  }
  const quarter = Math.floor(now() / 900) * 900 + 900;
  await tick(w.env, quarter); // saves the plans once
  // Look between two posts, so nothing is due.
  await env.DB.prepare(
    "DELETE FROM schedule_jobs WHERE status='pending'",
  ).run();
  const minute = await w.rows(() => tick(w.env, quarter + 60));
  const every15 = await w.rows(() => tick(w.env, quarter + 900));
  expect(minute).toBeGreaterThan(0);
  // Ten automations all day stay near 1 percent of what the free plan allows.
  expect(minute).toBeLessThan(45);
  expect(every15).toBeLessThan(60);
  await get(`/api/automations/${s.id}/queue`)();
  expect(await w.rows(get("/api/automations"))).toBeLessThan(100);
  expect(await w.rows(get(`/api/automations/${s.id}/queue`))).toBeLessThan(150);
  // An open page asks this every few seconds.
  const latest = `/api/automations/${s.id}/queue/latest`;
  expect(await w.rows(get(latest))).toBeLessThan(8);
  // A day further ahead is planned when it is opened, and stays cheap too.
  const later = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  expect(
    await w.rows(get(`/api/automations/${s.id}/queue?day=${later}`)),
  ).toBeLessThan(250);
});
it("says in plain words when the database reached its daily limit", async () => {
  const response = await app.request(
    origin + "/api/me",
    { headers: { Cookie: "session=x; __Host-session=x" } },
    {
      ...env,
      DB: {
        prepare() {
          throw new Error(
            "D1_ERROR: Your account has exceeded D1's free tier daily row read limit.",
          );
        },
      },
    } as any,
  );
  expect(response.status).toBe(503);
  const body = (await response.json()) as any;
  expect(body.error).toBe("daily_limit");
  expect(body.message).toMatch(/works again in about \d+ (minutes?|hours)/);
});

it("plans a new day in the first minute, not only every 15 minutes", async () => {
  const { id } = await setup();
  const at = Math.floor(now() / 900) * 900 + 60;
  const pending = async () =>
    (
      await env.DB.prepare(
        "SELECT count(*) AS n FROM schedule_jobs WHERE automation_id=?",
      )
        .bind(id)
        .first<any>()
    ).n;
  provider({ runs: [{ id: "last-night" }] });
  await tick(env, at);
  const planned = await pending();
  expect(planned).toBeGreaterThan(0);
  await tick(env, at + 60);
  expect(await pending()).toBe(planned);
  await tick(env, at + 86400);
  expect(await pending()).toBeGreaterThan(planned);
});
it("cleans up ended logins once a day and keeps the ones in use", async () => {
  const { request } = await setup();
  const user = (await env.DB.prepare("SELECT id FROM users").first<any>()).id;
  await env.DB.prepare("INSERT INTO sessions VALUES('ended',?,'x',?)")
    .bind(user, now() - 3 * 86400)
    .run();
  // Small picture copies of an automation that was put away go too, others stay.
  const first: any = await env.DB.prepare("SELECT * FROM automations").first();
  const away: Record<string, any> = {
    ...first,
    id: crypto.randomUUID(),
    flow_id: "away",
    callback_hash: "away",
    archived_at: now(),
  };
  await env.DB.prepare(
    `INSERT INTO automations(${Object.keys(away).join(",")}) VALUES(${Object.keys(away).map(() => "?")})`,
  )
    .bind(...Object.values(away))
    .run();
  for (const owner of [first.id, away.id])
    await env.DB.prepare(
      "INSERT INTO pin_pictures VALUES(?,'profile','pin','a.jpg','image/jpeg',1,x'00',1)",
    )
      .bind(owner)
      .run();
  const day = Math.floor(now() / 86400) * 86400;
  await tick(env, day + 201 * 60);
  const sessions = async () =>
    (await env.DB.prepare("SELECT count(*) AS n FROM sessions").first<any>()).n;
  const before = await sessions();
  await tick(env, day + 200 * 60);
  expect(await sessions()).toBe(before - 1);
  expect(
    (await env.DB.prepare("SELECT automation_id AS id FROM pin_pictures").all())
      .results,
  ).toEqual([{ id: first.id }]);
  expect((await request("/api/me")).status).toBe(200);
});
