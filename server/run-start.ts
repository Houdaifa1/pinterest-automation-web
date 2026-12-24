import { ap } from "./activepieces";
import { now, PublicError } from "./security";
import type { Automation, Env } from "./types";

// Activepieces starts our flow by replaying the trigger of an earlier run, and
// deletes runs after 30 days. The nightly check leaves a fresh run every day,
// so keep moving to a newer one instead of holding on to the first run forever.
const REFRESH_AFTER = 7 * 86400;
const TOO_OLD = 28 * 86400;
const GONE = ["run_expired", "service_not_found", "service_refused"];

export type RunSource = { id: string; at: number };
type Startable = Pick<Automation, "id" | "flow_id" | "seed_run_id"> & {
  seed_at?: number | null;
};

export async function usableRuns(
  key: string,
  projectId: string,
  flowId: string,
): Promise<RunSource[]> {
  const list = await ap(
    key,
    `/flow-runs?projectId=${encodeURIComponent(projectId)}&flowId=${encodeURIComponent(flowId)}&limit=25`,
  );
  const runs = (Array.isArray(list?.data) ? list.data : [])
    .filter(
      (r: any) =>
        typeof r?.id === "string" &&
        r.flowId === flowId &&
        (r.environment || "PRODUCTION") === "PRODUCTION" &&
        ["SUCCEEDED", "FAILED"].includes(r.status),
    )
    .map((r: any) => ({
      id: r.id as string,
      ok: r.status === "SUCCEEDED",
      at:
        Math.floor(Date.parse(r.created || r.startTime || "") / 1000) || now(),
    }))
    .filter((r: any) => r.at > now() - TOO_OLD);
  // A successful run has a complete trigger. A failed one is only a last resort.
  return runs.sort(
    (a: any, b: any) => Number(b.ok) - Number(a.ok) || b.at - a.at,
  );
}

async function remember(env: Env, a: Startable, run: RunSource) {
  await env.DB.prepare(
    "UPDATE automations SET seed_run_id=?,seed_at=? WHERE id=?",
  )
    .bind(run.id, run.at, a.id)
    .run();
}

// Starts the published flow once. Throws a PublicError that says why it could not.
export async function startRun(
  env: Env,
  a: Startable,
  key: string,
  projectId: string,
): Promise<string> {
  const start = async (run: RunSource) => {
    const started = await ap(
      key,
      `/flow-runs/${encodeURIComponent(run.id)}/retry`,
      "POST",
      { projectId, strategy: "ON_LATEST_VERSION" },
    );
    if (typeof started?.id !== "string")
      throw new PublicError(
        "service_response",
        "Activepieces did not confirm the start.",
        502,
      );
    if (run.id !== a.seed_run_id || run.at !== a.seed_at)
      await remember(env, a, run);
    return started.id as string;
  };
  const saved =
    a.seed_run_id && a.seed_at ? { id: a.seed_run_id, at: a.seed_at } : null;
  const tried = new Set<string>();
  if (saved && saved.at > now() - REFRESH_AFTER) {
    tried.add(saved.id);
    try {
      return await start(saved);
    } catch (e) {
      // Only a clear refusal is safe to follow with another start.
      if (!(e instanceof PublicError && GONE.includes(e.code))) throw e;
    }
  }
  const options = await usableRuns(key, projectId, a.flow_id!);
  if (a.seed_run_id && !options.some((r) => r.id === a.seed_run_id))
    options.push({ id: a.seed_run_id, at: a.seed_at || 0 });
  for (const run of options.filter((r) => !tried.has(r.id)).slice(0, 3)) {
    try {
      return await start(run);
    } catch (e) {
      if (!(e instanceof PublicError && GONE.includes(e.code))) throw e;
    }
  }
  throw new PublicError(
    "seed_expired",
    "Activepieces has no recent run to start from. Press Restart posting.",
    409,
  );
}
