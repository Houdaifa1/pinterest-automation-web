import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, Image as ImageIcon, X } from "lucide-react";
import { api } from "./api";
export type QueuePin = {
  id: string;
  status: string;
  title: string;
  description: string;
  link: string;
  media: string;
  board: string;
  pinUrl: string;
  postedAt: string;
  error: string;
  keywords?: string;
  rowNumber?: number;
  publishAfter?: string | null;
  productPaused?: boolean;
};
type Posted = Record<string, { image: string; tags: string[] }>;
const pinNumber = (url: string) =>
  url.match(/^https:\/\/(?:www\.)?pinterest\.com\/pin\/(\d{5,30})\/?$/)?.[1];
const words: Record<string, string> = {
  Ready: "Ready",
  Done: "Posted",
  Draft: "Draft",
  Error: "Problem",
  "Needs review": "Check this pin",
  Posting: "Posting now",
  Skip: "Removed",
};
// A changed file gets a new address, so an old picture is never shown for it.
const mark = (text: string) =>
  [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);

// Pictures and tags of posted pins come from Pinterest, a page of pins at a time.
export function usePosted(
  automationId: string,
  accountId: string,
  pins: QueuePin[],
) {
  const [found, setFound] = useState<Posted>({});
  const asked = useRef(new Set<string>());
  const numbers = pins
    .map((p) => pinNumber(p.pinUrl || ""))
    .filter((n): n is string => Boolean(n));
  useEffect(() => {
    const next = numbers.filter((n) => !asked.current.has(n));
    for (let i = 0; i < next.length; i += 25) {
      const part = next.slice(i, i + 25);
      part.forEach((n) => asked.current.add(n));
      api(
        `/api/automations/${automationId}/posted/${encodeURIComponent(accountId)}?pins=${part.join(",")}`,
      )
        .then((r) => setFound((old) => ({ ...old, ...r.pins })))
        .catch(() => {});
    }
  }, [automationId, accountId, numbers.join(",")]);
  return (pin: QueuePin) => {
    const posted = found[pinNumber(pin.pinUrl || "") || ""],
      tags = (pin.keywords || "").split(/\s+/).filter(Boolean);
    return {
      image: posted?.image || "",
      tags: tags.length ? tags : posted?.tags || [],
    };
  };
}
function Picture({
  automationId,
  accountId,
  pin,
  image,
  version,
}: {
  automationId: string;
  accountId: string;
  pin: QueuePin;
  image: string;
  version: number;
}) {
  // Only a flow that sends tags also sends pictures.
  const own =
    pin.status !== "Done" && pin.keywords !== undefined && pin.media
      ? `/api/automations/${automationId}/pictures/${encodeURIComponent(accountId)}/${encodeURIComponent(pin.id)}?v=${mark(pin.media)}`
      : "";
  const source = image || own;
  const [failed, setFailed] = useState("");
  const missing = !source || failed === `${source}|${version}`;
  return missing ? (
    <span className="pin-blank" aria-hidden="true">
      <ImageIcon size={26} />
    </span>
  ) : (
    <img
      key={version}
      src={source}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(`${source}|${version}`)}
    />
  );
}
export function PinGrid({
  automationId,
  accountId,
  pins,
  look,
  when,
  numbered,
  plain,
  version,
  disabled,
  act,
}: {
  automationId: string;
  accountId: string;
  pins: QueuePin[];
  look: (pin: QueuePin) => { image: string; tags: string[] };
  when: (pin: QueuePin) => string;
  numbered: boolean;
  plain: boolean;
  version: number;
  disabled: boolean;
  act: (
    pin: QueuePin,
    action: "edit" | "remove" | "restore" | "approve",
  ) => void;
}) {
  const [openId, setOpenId] = useState("");
  const shown = pins.find((p) => p.id === openId);
  const actions = (pin: QueuePin, go: (run: () => void) => void) =>
    ["Posting", "Done"].includes(pin.status) ? null : (
      <>
        {pin.status === "Draft" && (
          <button
            className="primary"
            disabled={disabled}
            onClick={() => go(() => act(pin, "approve"))}
          >
            Approve
          </button>
        )}
        <button disabled={disabled} onClick={() => go(() => act(pin, "edit"))}>
          Edit
        </button>
        {pin.status === "Skip" ? (
          <button
            disabled={disabled}
            onClick={() => go(() => act(pin, "restore"))}
          >
            Restore to review
          </button>
        ) : (
          <button
            disabled={disabled}
            onClick={() => go(() => act(pin, "remove"))}
          >
            Remove
          </button>
        )}
      </>
    );
  const close = (run: () => void) => {
    setOpenId("");
    run();
  };
  return (
    <>
      <ul className={`pin-grid ${plain ? "plain" : ""}`}>
        {pins.map((pin, index) => {
          const { image, tags } = look(pin);
          return (
            <li key={pin.id}>
              <button
                className="pin-card"
                aria-label={`Open pin: ${pin.title || "Untitled pin"}`}
                onClick={() => setOpenId(pin.id)}
              >
                <span className="pin-picture">
                  <Picture
                    automationId={automationId}
                    accountId={accountId}
                    pin={pin}
                    image={image}
                    version={version}
                  />
                  {numbered && <span className="pin-number">{index + 1}</span>}
                  {pin.status !== "Ready" && pin.status !== "Done" && (
                    <span className="pin-state">
                      {words[pin.status] || pin.status}
                    </span>
                  )}
                </span>
                <span className="pin-time">{when(pin)}</span>
                <span className="pin-title">{pin.title || "Untitled pin"}</span>
                <span className="pin-board">
                  {pin.board || "Board not set"}
                </span>
                {tags.length > 0 && (
                  <span className="pin-tags">
                    {tags.slice(0, 3).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                    {tags.length > 3 && <span>+{tags.length - 3}</span>}
                  </span>
                )}
                {pin.error && <span className="pin-problem">{pin.error}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {shown && (
        <Dialog.Root open onOpenChange={(open) => !open && setOpenId("")}>
          <Dialog.Portal>
            <Dialog.Overlay className="overlay" />
            <Dialog.Content
              className="dialog pin-closeup"
              aria-describedby={undefined}
            >
              <Dialog.Close className="pin-close" aria-label="Close">
                <X size={20} />
              </Dialog.Close>
              <div className="pin-picture">
                <Picture
                  automationId={automationId}
                  accountId={accountId}
                  pin={shown}
                  image={look(shown).image}
                  version={version}
                />
              </div>
              <div className="pin-story">
                <p className="pin-time">
                  {when(shown)}
                  {shown.productPaused ? ", product paused" : ""}
                </p>
                <Dialog.Title>{shown.title || "Untitled pin"}</Dialog.Title>
                {shown.error && (
                  <p className="image-error" role="alert">
                    {shown.error}
                  </p>
                )}
                {shown.description && (
                  <p className="pin-text">{shown.description}</p>
                )}
                {look(shown).tags.length > 0 && (
                  <p className="pin-tags">
                    {look(shown).tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </p>
                )}
                <dl>
                  <dt>Board</dt>
                  <dd>{shown.board || "Not set"}</dd>
                  <dt>Link</dt>
                  <dd>
                    {/^https?:\/\//i.test(shown.link) ? (
                      <a
                        href={shown.link}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {shown.link.replace(/^https?:\/\/(www\.)?/, "")}
                      </a>
                    ) : (
                      "No link"
                    )}
                  </dd>
                  {shown.rowNumber && (
                    <>
                      <dt>Sheet row</dt>
                      <dd>{shown.rowNumber}</dd>
                    </>
                  )}
                </dl>
                <div className="button-row">
                  {pinNumber(shown.pinUrl) && (
                    <a
                      className="button primary"
                      href={shown.pinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View on Pinterest
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                  {!shown.pinUrl && actions(shown, close)}
                </div>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
