import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "react-router-dom";
import { ArrowRight, Clock, RefreshCw } from "lucide-react";
import { api, ApiError } from "./api";
import { QueuedBatchSchedule } from "./batch-schedule";
import { PinProgress } from "./pin-progress";
import {
  plannedPins,
  slotTime,
  slotInput,
  shiftDay,
} from "../shared/queue-plan";
import { plainReason } from "../shared/posting-health";
import type { Automation, Config } from "./types";
// The Sheet saves local times as text, such as 2026-12-24 17:09.
function wallTime(text: string) {
  const at = /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(text)
    ? Date.parse(text.slice(0, 16).replace(" ", "T") + "Z")
    : NaN;
  return Number.isNaN(at) ? text : slotTime(at / 1000, "UTC");
}
function daysReady(ready: number, perDay: number) {
  const days = Math.floor(ready / perDay);
  if (!ready) return "No pins ready";
  if (!days) return "Less than a day of pins ready";
  return `About ${days} day${days === 1 ? "" : "s"} of pins ready`;
}
export function Queue({
  automation,
  config,
  action,
  busy,
  onStatus,
}: {
  automation: Automation;
  config: Config;
  action: (name: string) => Promise<boolean>;
  busy: boolean;
  onStatus: () => void;
}) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState<unknown>(null),
    [working, setWorking] = useState(false),
    [accountId, setAccountId] = useState(config.accounts[0]?.id || ""),
    [selected, setSelected] = useState<any>(null),
    [patch, setPatch] = useState<any>({}),
    [notice, setNotice] = useState(""),
    [filter, setFilter] = useState("Ready"),
    [visible, setVisible] = useState(50),
    [moving, setMoving] = useState<any>(null),
    [moveTime, setMoveTime] = useState(""),
    [moveError, setMoveError] = useState<unknown>(null),
    [day, setDay] = useState(() =>
      slotInput(Date.now() / 1000, config.timeZone).slice(0, 10),
    );
  const loadId = useRef(0);
  const today = slotInput(Date.now() / 1000, config.timeZone).slice(0, 10);
  const chooseDay = (value: string) => {
    setDay(value);
    setMoving(null);
    setMoveError(null);
  };
  const wanted = useRef(0);
  const asked = useRef("");
  const load = async () => {
    const seq = ++loadId.current;
    try {
      const next = await api(
        `/api/automations/${automation.id}/queue?day=${encodeURIComponent(day)}`,
      );
      if (seq === loadId.current) {
        setData(next);
        if (next.status !== automation.status) onStatus();
      }
      return next;
    } catch (e) {
      if (seq === loadId.current) setError(e);
    }
  };
  // Something is moving: look every few seconds. Otherwise a slow look is enough.
  const inMotion =
    data?.sync?.state === "running" ||
    (data?.recent || []).some((j: any) =>
      ["dispatched", "claimed", "started"].includes(j.status),
    );
  useEffect(() => {
    const every = inMotion || wanted.current > Date.now() ? 3000 : 20000;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, every);
    return () => clearInterval(timer);
  }, [inMotion, data, day, automation.id]);
  // Opening the page or coming back to it reads the Sheet when the last read is old.
  const catchUp = async () => {
    const next = await load();
    if (!next?.schedulerEnabled || !["running", "paused"].includes(next.status))
      return;
    const oldest = Math.min(
      ...config.accounts.map(
        (a) =>
          next.snapshots.find((s: any) => s.accountId === a.id)?.syncedAt || 0,
      ),
    );
    if (
      Date.now() / 1000 - oldest < 600 ||
      next.sync?.state === "running" ||
      asked.current === `${automation.id}:${oldest}`
    )
      return;
    asked.current = `${automation.id}:${oldest}`;
    await api(`/api/automations/${automation.id}/queue/run`, "POST", {
      requestId: crypto.randomUUID(),
      accountId: config.accounts[0]?.id || "",
      sync: true,
      automatic: true,
    }).catch(() => {});
    wanted.current = Date.now() + 90000;
    await load();
  };
  useEffect(() => {
    void catchUp();
    const back = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [
    automation.id,
    automation.appliedRevision,
    automation.status,
    automation.schedulerEnabled,
    automation.daySlotsEnabled,
    automation.batchScheduleEnabled,
    day,
  ]);
  const run = async (sync: boolean) => {
    if (
      !sync &&
      !window.confirm(
        "Post the next ready pin for this account now? Your daily limit still applies.",
      )
    )
      return;
    setWorking(true);
    setError(null);
    setNotice("");
    try {
      const r = await api(
        `/api/automations/${automation.id}/queue/run`,
        "POST",
        { requestId: crypto.randomUUID(), accountId, sync },
      );
      if (!sync)
        setNotice(r.message || "Posting now. This takes about a minute.");
      wanted.current = Date.now() + 90000;
    } catch (e) {
      // The page itself shows why a read or post did not start.
      if (!(e instanceof ApiError && e.code === "not_started")) setError(e);
    } finally {
      await load();
      setWorking(false);
    }
  };
  const snap = data?.snapshots.find((s: any) => s.accountId === accountId),
    counts = snap?.counts,
    total = counts
      ? (Object.values(counts).reduce((a: any, n: any) => a + n, 0) as number)
      : 0,
    ready = counts?.Ready || 0,
    published = counts?.Done || 0,
    review =
      (counts?.Draft || 0) +
      (counts?.["Needs review"] || 0) +
      (counts?.Error || 0),
    future = (data?.schedule || [])
      .filter((s: any) => s.account_id === accountId && s.status === "pending")
      .map((s: any) => ({
        ...s,
        excludedBatches: automation.batchScheduleEnabled
          ? (
              data?.batchSchedules?.find((p: any) => p.accountId === accountId)
                ?.overrides || []
            ).map((o: any) => o.batchId)
          : [],
      })),
    profile = config.accounts.find((a) => a.id === accountId),
    stale = snap && Date.now() / 1000 - snap.syncedAt > 900,
    syncing = data?.sync?.state === "running",
    health = data?.health?.[accountId],
    age = snap ? Math.floor((Date.now() / 1000 - snap.syncedAt) / 60) : 0,
    readAt = !snap
      ? ""
      : age < 1
        ? "Updated just now"
        : age < 60
          ? `Updated ${age} min ago`
          : `Updated ${slotTime(snap.syncedAt, config.timeZone)}`;
  useEffect(() => {
    if (!config.accounts.some((a) => a.id === accountId))
      setAccountId(config.accounts[0]?.id || "");
  }, [config.accounts, accountId]);
  const plan = plannedPins(
    snap?.pins || [],
    future,
    config.timeZone,
    automation.status === "running" && Boolean(profile?.on),
  );
  const planned = new Map(plan.map((p) => [p.pin.id, p.slot]));
  const shown = (snap?.pins || []).filter(
    (p: any) =>
      filter === "All" ||
      (filter === "Attention"
        ? ["Draft", "Error", "Needs review", "Posting"].includes(p.status)
        : p.status === filter),
  );
  const recent = (data?.recent || [])
    .filter((j: any) => j.account_id === accountId)
    .slice(0, 8);
  const jobLabel = (j: any) =>
    (
      ({
        completed: "Posted",
        pending: "Trying again",
        missed: "Missed",
        review: "Did not go out",
        dispatched: "Starting",
        claimed: "Starting",
        started: "Publishing",
        finished: "Finished · no pin published",
        cancelled: "Cancelled",
      }) as Record<string, string>
    )[j.status] || j.status;
  // A posted pin needs no second word next to "Posted".
  const jobDetail = (j: any) =>
    j.detail && j.status !== "completed" ? plainReason(j.detail) : "";

  const daySlots = (data?.day === day ? data.daySlots : []).filter(
    (j: any) =>
      j.account_id === accountId &&
      !["cancelled", "skipped"].includes(j.status),
  );
  const batchPolicy = data?.batchSchedules?.find(
    (p: any) => p.accountId === accountId,
  );
  const currentBatch = batchPolicy?.overrides.find(
    (p: any) => p.batchId === batchPolicy.nextBatchId,
  );
  const allowance = Math.max(
    profile?.legacyDailyCap || profile?.pinsPerDay || 1,
    daySlots.filter(
      (j: any) =>
        j.origin !== "manual" && !["missed", "review"].includes(j.status),
    ).length,
  );
  const command = async (pin: any, changes: any) => {
    setWorking(true);
    setError(null);
    try {
      const r = await api(
        `/api/automations/${automation.id}/queue/commands`,
        "POST",
        {
          requestId: crypto.randomUUID(),
          accountId,
          pinId: pin.id,
          patch: changes,
        },
      );
      setNotice(r.message);
      setSelected(null);
      await load();
      await run(true);
    } catch (e) {
      setError(e);
    } finally {
      setWorking(false);
    }
  };
  if (automation.status === "starting" && !automation.sheetUrl)
    return (
      <div className="empty" role="status">
        <h2>Setting up</h2>
        <p>
          We are making your Google Sheet and testing your connections. This
          takes about 5 minutes, sometimes 15. You can close this page.
        </p>
        <p>
          Do not change the new flow in Activepieces until it is done. Then you
          make your first pins here.
        </p>
      </div>
    );
  return (
    <section className="queue-workspace">
      <div className="queue-top">
        <div>
          <h2>Your next pins, in order.</h2>
          <p>Review your content. Keep the queue moving.</p>
        </div>
        <Link
          className="button primary"
          to={`/automations/${automation.id}/pins`}
        >
          Make pins
          <ArrowRight size={16} />
        </Link>
      </div>
      {!automation.deployed ? (
        <div className="empty">
          <h3>Connect your first account</h3>
          <p>Finish setup to see its queue and posting plan.</p>
          <Link
            className="button primary"
            to={`/automations/${automation.id}/setup`}
          >
            Finish setup
          </Link>
        </div>
      ) : (
        <>
          <div className="queue-toolbar">
            <label className="field">
              <span>Pinterest account</span>
              <select
                value={accountId}
                disabled={working || busy}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {config.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    @{a.username}
                  </option>
                ))}
              </select>
            </label>
            <div className="queue-refresh">
              <small role="status">
                {syncing ? "Reading your Sheet…" : readAt}
              </small>
              <button
                disabled={working || busy || syncing}
                onClick={() =>
                  void (data?.schedulerEnabled ? run(true) : load())
                }
              >
                <RefreshCw size={15} />
                Refresh
              </button>
            </div>
          </div>
          {error != null && (
            <div className="error" role="alert">
              {error instanceof Error
                ? error.message
                : "This action could not finish."}
              <button
                onClick={() => {
                  setError(null);
                  void load();
                }}
              >
                Try again
              </button>
            </div>
          )}
          {notice && (
            <p className="inline-help" role="status">
              {notice}
            </p>
          )}
          {health && ["stop", "wait"].includes(health.level) && (
            <div className={`health ${health.level}`} role="status">
              <div>
                <strong>{health.title}</strong>
                <p>{health.detail}</p>
                {health.at && (
                  <small>{slotTime(health.at, config.timeZone)}</small>
                )}
              </div>
              {health.fix === "restart" && (
                <button
                  className="primary"
                  disabled={busy || working}
                  onClick={() => void action("deploy")}
                >
                  Restart posting
                </button>
              )}
              {health.fix === "refresh" && (
                <button
                  className="primary"
                  disabled={busy || working}
                  onClick={async () => {
                    if (await action("reconcile")) await catchUp();
                  }}
                >
                  Check again
                </button>
              )}
              {health.fix === "resume" && (
                <button
                  className="primary"
                  disabled={busy || working}
                  onClick={() => void action("resume")}
                >
                  Resume
                </button>
              )}
              {health.fix === "reconnect" && (
                <Link
                  className="button primary"
                  to={`/automations/${automation.id}/setup?reconnect=1`}
                >
                  Reconnect
                </Link>
              )}
              {health.fix === "attention" && (
                <button
                  className="primary"
                  onClick={() => setFilter("Attention")}
                >
                  Show me
                </button>
              )}
            </div>
          )}
          {data?.sync?.state === "failed" &&
            !syncing &&
            !["stop", "wait"].includes(health?.level) && (
              <p className="image-error" role="status">
                The Sheet could not be read. {data.sync.reason}
              </p>
            )}
          {data?.schedulerEnabled && (
            <div className="panel next-post-summary">
              <span className="eyebrow">
                {["starting", "applying"].includes(automation.status)
                  ? "Updating"
                  : automation.status === "paused" || !profile?.on
                    ? "Paused"
                    : automation.status !== "running"
                      ? "Stopped"
                      : "Next post"}
              </span>
              <strong>
                {automation.status === "running" && profile?.on && future[0]
                  ? snap && !ready
                    ? "No pins ready"
                    : slotTime(future[0].planned_at, config.timeZone)
                  : automation.status === "paused" || !profile?.on
                    ? "Your pins are kept"
                    : ["starting", "applying"].includes(automation.status)
                      ? "Checking your settings…"
                      : "No time planned"}
              </strong>
              <small>
                {snap
                  ? ready
                    ? `${ready} ${ready === 1 ? "pin" : "pins"} ready`
                    : "Make new pins to continue"
                  : "Your Sheet has not been read yet"}
                {batchPolicy?.batchId
                  ? ` · ${batchPolicy.pinsPerDay} a day for this batch`
                  : profile?.pinsPerDay
                    ? ` · ${profile.pinsPerDay} a day`
                    : ""}
                {` · ${config.timeZone}`}
              </small>
              {automation.status === "running" && profile?.on && ready > 0 && (
                <div className="button-row">
                  <button
                    disabled={working || busy || inMotion}
                    onClick={() => void run(false)}
                  >
                    Post next pin now
                  </button>
                </div>
              )}
            </div>
          )}
          {!data ? (
            <div className="empty" role="status">
              Reading your queue…
            </div>
          ) : !snap ? (
            <div className="empty">
              <h3>{syncing ? "Reading your Sheet…" : "Not read yet"}</h3>
              <p>Your pins show here after the first read of your Sheet.</p>
              {data.schedulerEnabled ? (
                <button
                  disabled={working || busy}
                  onClick={() => void run(true)}
                >
                  Read my Sheet
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={working || busy}
                  onClick={() => void action("deploy")}
                >
                  {busy ? "Connecting…" : "Connect live queue"}
                </button>
              )}
              {!data.schedulerEnabled && (
                <p>
                  Reconnect this flow and Sheet. A settings-only check runs
                  first; it does not publish pins.
                </p>
              )}
              <Link
                className="button"
                to={`/automations/${automation.id}/runs`}
              >
                Check recent runs
              </Link>
            </div>
          ) : (
            <>
              <div className="queue-stats">
                <div className="stat-ready">
                  <span>Ready to post</span>
                  <strong>{ready.toLocaleString()}</strong>
                </div>
                <div className="stat-posted">
                  <span>Posted</span>
                  <strong>{published.toLocaleString()}</strong>
                </div>
                <div>
                  <span>Total tracked</span>
                  <strong>{total.toLocaleString()}</strong>
                </div>
                <div className="stat-attention">
                  <span>Needs attention</span>
                  <strong>{review.toLocaleString()}</strong>
                </div>
              </div>
              <div className="panel coverage">
                <div className="section-heading">
                  <strong>
                    {profile?.on && profile.pinsPerDay
                      ? daysReady(
                          ready,
                          batchPolicy?.pinsPerDay || profile.pinsPerDay,
                        )
                      : "Posting is off"}
                  </strong>
                  <small>{syncing ? "Reading your Sheet…" : readAt}</small>
                </div>
                <PinProgress
                  ready={ready}
                  posted={published}
                  held={review}
                  total={total}
                />
                {!snap.complete && (
                  <p className="inline-help">
                    Some rows could not be read, so these numbers may be low.
                  </p>
                )}
              </div>
              <div className="queue-content">
                <div>
                  <div className="section-heading">
                    <h3>Pin queue</h3>
                  </div>
                  <div className="queue-filters" aria-label="Show pins">
                    {[
                      ["Ready", "Upcoming"],
                      ["Done", "Posted"],
                      ["Attention", "Needs attention"],
                      ["All", "All"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        aria-pressed={filter === value}
                        onClick={() => {
                          setFilter(value);
                          setVisible(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {!shown.length ? (
                    <div className="empty">
                      <h3>
                        {filter === "Ready"
                          ? "No pins ready"
                          : "No pins in this view"}
                      </h3>
                      {filter === "Ready" && (
                        <Link
                          className="button primary"
                          to={`/automations/${automation.id}/pins`}
                        >
                          {total ? "Make pins" : "Make your first pins"}
                        </Link>
                      )}
                    </div>
                  ) : (
                    <div className="queue-pins">
                      {shown.slice(0, visible).map((p: any, index: number) => (
                        <article className="panel pin-item" key={p.id}>
                          <div className="pin-cover">
                            <strong>{index + 1}</strong>
                          </div>
                          <div className="pin-detail">
                            <span className="eyebrow">
                              {p.status}
                              {p.productPaused ? " · Product paused" : ""}
                            </span>
                            <h4>{p.title || "Untitled pin"}</h4>
                            <strong className="pin-slot">
                              {planned.has(p.id)
                                ? `Planned ${slotTime(planned.get(p.id).planned_at, config.timeZone)}`
                                : p.status === "Done"
                                  ? p.postedAt
                                    ? `Posted ${wallTime(p.postedAt)}`
                                    : "Posted"
                                  : p.publishAfter
                                    ? `Not before ${p.publishAfter}`
                                    : p.status === "Ready"
                                      ? automation.status === "paused" ||
                                        !profile?.on
                                        ? "Posting paused"
                                        : "After current saved plan"
                                      : "Not queued"}
                            </strong>
                            <small>
                              {p.board || "Board not set"}
                              {p.rowNumber ? ` · Sheet row ${p.rowNumber}` : ""}
                            </small>
                            <p>{p.link || "No destination link"}</p>
                            {p.error && (
                              <p className="image-error">{p.error}</p>
                            )}
                            <div className="button-row">
                              {p.pinUrl &&
                              /^https:\/\/(www\.)?pinterest\.com\/pin\/\d+\/?$/.test(
                                p.pinUrl,
                              ) ? (
                                <a
                                  className="button"
                                  href={p.pinUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  View pin
                                </a>
                              ) : (
                                !["Posting", "Done"].includes(p.status) && (
                                  <>
                                    <button
                                      disabled={stale || working}
                                      onClick={() => {
                                        setSelected(p);
                                        setPatch({
                                          title: p.title,
                                          description: p.description,
                                          link: p.link,
                                        });
                                      }}
                                    >
                                      Edit
                                    </button>
                                    {p.status === "Skip" ? (
                                      <button
                                        disabled={stale || working}
                                        onClick={() =>
                                          void command(p, { status: "Draft" })
                                        }
                                      >
                                        Restore to review
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          disabled={stale || working}
                                          onClick={() => {
                                            if (
                                              window.confirm(
                                                "Remove this unposted pin from the queue? It stays recoverable.",
                                              )
                                            )
                                              void command(p, {
                                                status: "Skip",
                                              });
                                          }}
                                        >
                                          Remove
                                        </button>
                                        {p.status === "Draft" && (
                                          <button
                                            disabled={stale || working}
                                            onClick={() =>
                                              void command(p, {
                                                status: "Ready",
                                              })
                                            }
                                          >
                                            Approve
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </>
                                )
                              )}
                            </div>
                          </div>
                        </article>
                      ))}
                      {shown.length > visible && (
                        <button onClick={() => setVisible((v) => v + 50)}>
                          Show more pins
                        </button>
                      )}
                    </div>
                  )}
                  <p className="inline-help">
                    Pins post in this order. Each one is checked first, and a
                    pin with a problem is skipped and shown in Needs attention.
                  </p>
                </div>
                <aside className="panel upcoming-plan">
                  <h3>
                    <Clock size={16} /> Posting days
                  </h3>
                  {profile && batchPolicy?.nextBatchId && (
                    <QueuedBatchSchedule
                      key={
                        accountId +
                        batchPolicy.nextBatchId +
                        JSON.stringify(currentBatch)
                      }
                      account={profile}
                      initial={
                        currentBatch
                          ? {
                              pinsPerDay: currentBatch.pinsPerDay,
                              schedule: currentBatch.schedule,
                            }
                          : null
                      }
                      timeZone={config.timeZone}
                      disabled={working || busy}
                      save={async (posting) => {
                        setWorking(true);
                        try {
                          const result = await api(
                            `/api/automations/${automation.id}/accounts/${accountId}/batch-schedule`,
                            "PUT",
                            { batchId: batchPolicy.nextBatchId, posting },
                          );
                          if (result.needsUpdate && !(await action("deploy")))
                            throw new Error(
                              "Schedule saved. Retry the update before posting.",
                            );
                          await load();
                        } finally {
                          setWorking(false);
                        }
                      }}
                    />
                  )}
                  <div className="day-nav">
                    <button
                      aria-label="Previous posting day"
                      disabled={day <= shiftDay(today, -30) || working || busy}
                      onClick={() => chooseDay(shiftDay(day, -1))}
                    >
                      ‹
                    </button>
                    <input
                      aria-label="Posting day"
                      type="date"
                      disabled={working || busy}
                      value={day}
                      min={shiftDay(today, -30)}
                      max={shiftDay(today, 30)}
                      onChange={(e) => {
                        if (e.target.value) chooseDay(e.target.value);
                      }}
                    />
                    <button
                      aria-label="Next posting day"
                      disabled={day >= shiftDay(today, 30) || working || busy}
                      onClick={() => chooseDay(shiftDay(day, 1))}
                    >
                      ›
                    </button>
                  </div>
                  <p className="inline-help">
                    {day === today ? "Today" : day} · {daySlots.length}{" "}
                    {daySlots.length === 1 ? "slot" : "slots"} · up to{" "}
                    {allowance} pins
                  </p>
                  {data.day !== day ? (
                    <p role="status">Loading day…</p>
                  ) : daySlots.length ? (
                    daySlots.map((j: any) => (
                      <div className="slot-editor" key={j.id}>
                        <time>{slotTime(j.planned_at, config.timeZone)}</time>
                        {j.status !== "pending" ||
                        j.planned_at < Date.now() / 1000 ? (
                          <small>
                            {jobLabel(j)}
                            {jobDetail(j) && ` · ${jobDetail(j)}`}
                          </small>
                        ) : moving?.id === j.id ? (
                          <div className="slot-edit-fields">
                            <input
                              type="time"
                              aria-label="New posting time"
                              value={moveTime}
                              onChange={(e) => setMoveTime(e.target.value)}
                              onInput={(e) => {
                                setMoveTime(e.currentTarget.value);
                                setMoveError(null);
                              }}
                              disabled={working}
                            />
                            {moveError != null && (
                              <p className="image-error" role="alert">
                                {moveError instanceof Error
                                  ? moveError.message
                                  : "This time could not be saved."}
                              </p>
                            )}
                            <button
                              disabled={
                                working ||
                                !moveTime ||
                                moveTime ===
                                  slotInput(
                                    j.planned_at,
                                    config.timeZone,
                                  ).slice(11)
                              }
                              onClick={async () => {
                                setWorking(true);
                                setMoveError(null);
                                try {
                                  await api(
                                    `/api/automations/${automation.id}/queue/schedule/${j.id}`,
                                    "POST",
                                    {
                                      expectedAt: moving.planned_at,
                                      time:
                                        slotInput(
                                          j.planned_at,
                                          config.timeZone,
                                        ).slice(0, 11) + moveTime,
                                    },
                                  );
                                  setMoving(null);
                                  setNotice(
                                    "Posting slot updated. Daily settings are unchanged.",
                                  );
                                  await load();
                                } catch (e) {
                                  setMoveError(e);
                                } finally {
                                  setWorking(false);
                                }
                              }}
                            >
                              {working ? "Saving…" : "Save time"}
                            </button>
                            <button
                              disabled={working}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    "Remove this upcoming time? Your pins stay in the queue.",
                                  )
                                )
                                  return;
                                setWorking(true);
                                setMoveError(null);
                                try {
                                  await api(
                                    `/api/automations/${automation.id}/queue/schedule/${j.id}`,
                                    "DELETE",
                                    { expectedAt: moving.planned_at },
                                  );
                                  setMoving(null);
                                  await load();
                                } catch (e) {
                                  setMoveError(e);
                                } finally {
                                  setWorking(false);
                                }
                              }}
                            >
                              Remove time
                            </button>
                            <button
                              disabled={working}
                              onClick={() => {
                                setMoving(null);
                                setMoveError(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            disabled={working || busy}
                            onClick={() => {
                              setMoving(j);
                              setMoveTime(
                                slotInput(j.planned_at, config.timeZone).slice(
                                  11,
                                ),
                              );
                              setMoveError(null);
                            }}
                          >
                            Change time
                          </button>
                        )}
                      </div>
                    ))
                  ) : (
                    <p>No posting slots on this day.</p>
                  )}
                  <small>
                    {config.timeZone} · saved slots
                    {automation.status === "paused" || !profile?.on
                      ? " · paused"
                      : ["starting", "applying"].includes(automation.status)
                        ? " · updating"
                        : ""}
                  </small>
                  <h3>Recent results</h3>
                  {recent.length ? (
                    recent.map((j: any) => (
                      <div className="slot-result" key={j.id}>
                        <time>{slotTime(j.planned_at, config.timeZone)}</time>
                        <strong>{jobLabel(j)}</strong>
                        {jobDetail(j) && <small>{jobDetail(j)}</small>}
                      </div>
                    ))
                  ) : (
                    <p>No posting result recorded here yet.</p>
                  )}
                  <Link to={`/automations/${automation.id}/runs`}>
                    View Activepieces runs
                  </Link>
                </aside>
              </div>
            </>
          )}
          <details className="panel automation-controls">
            <summary>Automation controls</summary>
            <p>
              Pausing keeps your pins. A post that already started may still go
              out.
            </p>
            <div className="button-row">
              <button
                disabled={busy || working}
                onClick={() =>
                  void action(
                    automation.status === "paused" ? "resume" : "pause",
                  )
                }
              >
                {automation.status === "paused"
                  ? "Resume automation"
                  : "Pause automation"}
              </button>
              {automation.sheetUrl && (
                <a
                  className="button"
                  href={automation.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Sheet
                </a>
              )}
            </div>
          </details>
          {data?.commands?.length > 0 && (
            <details className="panel automation-controls">
              <summary>Recent content changes</summary>
              {data.commands.map((cmd: any) => (
                <div className="review-row" key={cmd.id}>
                  <span>{cmd.pin_id}</span>
                  <span>
                    {cmd.status}
                    {cmd.detail ? " · " + cmd.detail : ""}
                  </span>
                </div>
              ))}
            </details>
          )}
          {selected && (
            <Dialog.Root
              open={true}
              onOpenChange={(open) => !open && setSelected(null)}
            >
              <Dialog.Portal>
                <Dialog.Overlay className="overlay" />
                <Dialog.Content className="dialog" aria-describedby={undefined}>
                  <div className="dialog-head">
                    <Dialog.Title>Edit queued pin</Dialog.Title>
                    <button onClick={() => setSelected(null)}>Close</button>
                  </div>
                  <div className="dialog-body">
                    <label className="field">
                      <span>Title</span>
                      <input
                        value={patch.title}
                        maxLength={100}
                        onChange={(e) =>
                          setPatch({ ...patch, title: e.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Description</span>
                      <textarea
                        value={patch.description}
                        maxLength={800}
                        onChange={(e) =>
                          setPatch({ ...patch, description: e.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Destination link (optional)</span>
                      <input
                        type="url"
                        value={patch.link}
                        onChange={(e) =>
                          setPatch({ ...patch, link: e.target.value })
                        }
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={
                        working ||
                        JSON.stringify(patch) ===
                          JSON.stringify({
                            title: selected.title,
                            description: selected.description,
                            link: selected.link,
                          })
                      }
                      onClick={() => void command(selected, patch)}
                    >
                      Save to Sheet
                    </button>
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
        </>
      )}
    </section>
  );
}
