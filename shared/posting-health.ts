export type Health = {
  level: "ok" | "wait" | "empty" | "off" | "stop";
  title: string;
  detail: string;
  at?: number;
  fix?: "restart" | "refresh" | "resume" | "reconnect" | "pins" | "attention";
};
export type LastSlot = {
  status: string;
  detail?: string | null;
  planned_at: number;
  started_at?: number | null;
} | null;

const oldWords: [RegExp, string][] = [
  [/^Missed slot/, "Posting was not possible at this time."],
  [/^Execution could not be confirmed/, "Activepieces did not start the run."],
  [
    /^Execution did not finish/,
    "The run stopped before it finished. This pin will not be posted twice.",
  ],
];
export function plainReason(detail?: string | null) {
  const text = (detail || "").trim();
  return oldWords.find(([match]) => match.test(text))?.[1] || text;
}
function fixFor(reason: string): Health["fix"] {
  if (/Restart posting|did not start the run/.test(reason)) return "restart";
  if (/key needs reconnecting/.test(reason)) return "reconnect";
  if (/changed in Activepieces/.test(reason)) return "refresh";
  if (/paused in Activepieces/.test(reason)) return "resume";
}
// A stop, or a post that keeps failing to start.
export function inTrouble(health?: Health | null) {
  return health?.level === "stop" || health?.title === "Trying to post";
}
// One honest answer to "is it posting?", from what really happened last.
export function postingHealth(input: {
  status: string;
  errorCode?: string | null;
  on: boolean;
  ready: number;
  last: LastSlot;
}): Health {
  const { status, errorCode, on, ready, last } = input;
  if (["starting", "applying"].includes(status))
    return {
      level: "wait",
      title: "Updating your settings",
      detail: "Posting continues as soon as this is done.",
    };
  if (status === "problem")
    return errorCode === "external_change"
      ? {
          level: "stop",
          title: "Posting is stopped",
          detail: "The flow was changed in Activepieces.",
          fix: "refresh",
        }
      : {
          level: "stop",
          title: "Posting is stopped",
          detail: "The last settings check failed in Activepieces.",
          fix: "restart",
        };
  if (status === "paused" || !on)
    return {
      level: "off",
      title: "Posting is paused",
      detail: "Your pins stay in the queue.",
      ...(status === "paused" ? { fix: "resume" as const } : {}),
    };
  const reason = plainReason(last?.detail);
  if (last && !/paused at this time/.test(reason)) {
    const at = last.planned_at;
    if (last.status === "pending" && reason)
      return {
        level: "wait",
        title: "Trying to post",
        detail: fixFor(reason)
          ? reason
          : `${reason} The next try is in a few minutes.`,
        at,
        fix: fixFor(reason),
      };
    if (["dispatched", "claimed", "started"].includes(last.status))
      return {
        level: "wait",
        title: "Posting now",
        detail: "This takes about a minute.",
        at,
      };
    if (last.status === "missed")
      return {
        level: "stop",
        title: "The last post was missed",
        detail: reason || "Posting was not possible at this time.",
        at,
        fix: fixFor(reason),
      };
    if (last.status === "review")
      return {
        level: "stop",
        title: "The last post did not go out",
        detail:
          reason === "error"
            ? "The run failed in Activepieces. Open Activity to see it."
            : reason,
        at,
        fix: fixFor(reason),
      };
    if (reason === "needs reconnect")
      return {
        level: "stop",
        title: "Pinterest needs a new sign in",
        detail: "Reconnect this account in Activepieces, then post again.",
        at,
        fix: "reconnect",
      };
    if (reason === "wrong account")
      return {
        level: "stop",
        title: "The wrong Pinterest account is connected",
        detail: "Nothing was posted. Connect the right account.",
        at,
        fix: "reconnect",
      };
    if (/^nothing published|needs review/.test(reason))
      return {
        level: "stop",
        title: "The last pins were refused",
        detail: "Open Needs attention to see the reason for each pin.",
        at,
        fix: "attention",
      };
    if (["setup problem", "pinterest problem"].includes(reason))
      return {
        level: "stop",
        title: "The last post did not go out",
        detail:
          reason === "setup problem"
            ? "Something in the Sheet setup is wrong. The reason is in its Accounts tab."
            : "Pinterest did not answer. The pin stays in the queue.",
        at,
      };
  }
  if (!ready)
    return {
      level: "empty",
      title: "No pins waiting",
      detail: "Make new pins and they post by themselves.",
      fix: "pins",
    };
  return last?.status === "completed"
    ? {
        level: "ok",
        title: "Posting works",
        detail: "The last pin was posted.",
        at: last.planned_at,
      }
    : {
        level: "ok",
        title: "Ready to post",
        detail: "Your next pin goes out at the next time.",
      };
}
