import { expect, it } from "vitest";
import { plainReason, postingHealth } from "../shared/posting-health";
const base = { status: "running", on: true, ready: 37, last: null };
const slot = (status: string, detail: string | null = null) => ({
  status,
  detail,
  planned_at: 100,
});
it("never calls a stopped account healthy", () => {
  for (const [last, title] of [
    [slot("missed", "Missed slot; no catch-up burst"), /missed/i],
    [
      slot(
        "review",
        "Execution could not be confirmed. Check Activity before creating another attempt.",
      ),
      /did not go out/i,
    ],
    [slot("finished", "needs reconnect"), /sign in/i],
    [slot("finished", "wrong account"), /wrong/i],
    [
      slot("finished", "nothing published (every due row had a problem)"),
      /refused/i,
    ],
  ] as const) {
    const h = postingHealth({ ...base, last });
    expect(h.level).toBe("stop");
    expect(h.title).toMatch(title);
    expect(h.detail.length).toBeGreaterThan(10);
  }
});
it("names the reason and the one thing to press", () => {
  expect(
    postingHealth({ ...base, status: "problem", errorCode: "external_change" }),
  ).toMatchObject({ level: "stop", fix: "refresh" });
  expect(
    postingHealth({
      ...base,
      last: slot(
        "missed",
        "Activepieces has no recent run to start from. Press Restart posting.",
      ),
    }).fix,
  ).toBe("restart");
  expect(
    postingHealth({
      ...base,
      last: slot("pending", "Your Activepieces plan has no run credits left."),
    }),
  ).toMatchObject({ level: "wait", title: "Trying to post" });
});
it("tells an empty queue apart from a working one", () => {
  expect(postingHealth({ ...base, ready: 0 }).level).toBe("empty");
  expect(
    postingHealth({ ...base, last: slot("finished", "queue empty") }).level,
  ).toBe("ok");
  expect(
    postingHealth({ ...base, last: slot("completed", "published") }).title,
  ).toBe("Posting works");
  expect(
    postingHealth({
      ...base,
      last: slot("missed", "Posting was paused at this time."),
    }).level,
  ).toBe("ok");
  expect(plainReason("Missed slot; no catch-up burst")).not.toMatch(/burst/);
});
