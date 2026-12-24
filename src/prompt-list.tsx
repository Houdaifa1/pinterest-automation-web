import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { api } from "./api";
import { copyText } from "./copy-text";
import { slotTime } from "../shared/queue-plan";
// What happened with a prompt, in words. The member never has to remember it.
export function promptProgress(b: {
  total: number;
  made?: number;
  posted?: number;
}) {
  const made = Math.min(b.made || 0, b.total),
    posted = Math.min(b.posted || 0, b.total);
  if (!made) return "";
  if (posted === b.total)
    return b.total === 1 ? "Posted" : `All ${b.total} posted`;
  const queue =
    made === b.total
      ? `${made === 1 ? "It is" : `All ${made} are`} in your queue`
      : `${made} of ${b.total} in your queue so far`;
  return posted ? `${queue}, ${posted} posted` : queue;
}
function about(b: any) {
  const urls = [
    ...new Set(
      (b.input?.destinations || b.input?.lines || [])
        .map((d: any) => d.url)
        .filter(Boolean),
    ),
  ] as string[];
  if (!urls.length) return "Without links";
  const first = urls[0].replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return urls.length > 1 ? `${first} and ${urls.length - 1} more` : first;
}
export function PromptList({
  automationId,
  accountId,
  username,
  timeZone,
  version,
  open,
  onCopied,
  similar,
}: {
  automationId: string;
  accountId: string;
  username: string;
  timeZone: string;
  version: number;
  open: (batch: any, blocked?: boolean) => void;
  onCopied: () => void;
  similar: (batch: any) => void;
}) {
  const [batches, setBatches] = useState<any[] | null>(null),
    [all, setAll] = useState(false),
    [busy, setBusy] = useState(""),
    [failed, setFailed] = useState("");
  const load = () =>
    api(`/api/automations/${automationId}/batches`)
      .then((r) => setBatches(r.batches))
      .catch(() => setBatches((old) => old || []));
  useEffect(() => {
    void load();
  }, [automationId, version]);
  useEffect(() => setAll(false), [accountId]);
  const mine = (batches || []).filter((b) => b.accountId === accountId);
  if (!mine.length) return null;
  const one = (id: string) =>
    api(`/api/automations/${automationId}/batches/${id}`).then((r) => r.batch);
  const copy = async (id: string) => {
    setBusy(id);
    setFailed("");
    const batch = one(id);
    try {
      await copyText(batch.then((b) => b.prompt as string));
      await api(
        `/api/automations/${automationId}/batches/${id}/copy`,
        "POST",
        {},
      ).catch(() => {});
      onCopied();
      await load();
    } catch {
      // The browser refused the copy: show the text so it can be copied by hand.
      await batch
        .then((b) => open(b, true))
        .catch(() => setFailed("This prompt could not be opened. Try again."));
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="panel prompt-list" aria-label="Your prompts">
      <div className="section-heading">
        <h3>Your prompts</h3>
        <small className="muted">@{username}</small>
      </div>
      {failed && (
        <p className="image-error" role="alert">
          {failed}
        </p>
      )}
      <ul>
        {mine.slice(0, all ? 100 : 4).map((b) => (
          <li key={b.id}>
            <div className="prompt-about">
              <strong>
                {b.total} {b.total === 1 ? "pin" : "pins"}
              </strong>
              <span>{about(b)}</span>
              <small>
                {b.copiedAt ? (
                  <span className="prompt-copied">
                    <Check size={14} aria-hidden="true" />
                    Copied {slotTime(b.copiedAt, timeZone)}
                  </span>
                ) : (
                  !b.made && (
                    <span className="prompt-waiting">Not copied yet</span>
                  )
                )}
                {promptProgress(b) && <span>{promptProgress(b)}</span>}
              </small>
            </div>
            <div className="button-row">
              <button
                onClick={() =>
                  void one(b.id)
                    .then((batch) => open(batch))
                    .catch(() =>
                      setFailed("This prompt could not be opened. Try again."),
                    )
                }
              >
                Open
              </button>
              {b.made >= b.total ? (
                // Its pins exist already, so the same prompt would make nothing new.
                <button onClick={() => similar(b)}>Make similar</button>
              ) : (
                <button
                  className={b.copiedAt || b.made ? "" : "primary"}
                  disabled={busy === b.id}
                  onClick={() => void copy(b.id)}
                >
                  <Copy size={14} aria-hidden="true" />
                  {b.copiedAt ? "Copy again" : "Copy prompt"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {mine.length > 4 && !all && (
        <button className="link-button" onClick={() => setAll(true)}>
          Show all {mine.length}
        </button>
      )}
    </section>
  );
}
