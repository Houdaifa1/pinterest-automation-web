import type { Config, Connection, Account } from "./types";
export function detectedConfig(
  config: Config,
  connections: Connection[],
): Config {
  const next = { ...config, accounts: [...config.accounts] };
  const active = connections.filter((c) => c.status === "ACTIVE");
  const sheets = active.filter((c) => c.service === "google");
  const mail = active.filter((c) => c.service === "gmail");
  if (!active.some((c) => c.id === next.google) && sheets.length === 1)
    next.google = sheets[0].id;
  const google = active.find((c) => c.id === next.google);
  const matching = mail.filter(
    (c) =>
      c.identity && c.identity.toLowerCase() === google?.identity.toLowerCase(),
  );
  if (!active.some((c) => c.id === next.gmail)) {
    if (matching.length === 1) next.gmail = matching[0].id;
    else if (
      mail.length === 1 &&
      (!google?.identity ||
        !mail[0].identity ||
        mail[0].identity.toLowerCase() === google.identity.toLowerCase())
    )
      next.gmail = mail[0].id;
  }
  if (google?.identity.includes("@")) next.botEmail = google.identity;
  const bots = active.filter((c) => c.service === "telegram");
  if (!active.some((c) => c.id === next.telegram) && bots.length === 1)
    next.telegram = bots[0].id;
  return next;
}
const guesses: [Account["category"], RegExp][] = [
  ["crochet", /crochet|knit|yarn|amigurumi/i],
  [
    "food",
    /recipe|food|cook|kitchen|bak(e|ing|ery)|meal|dinner|dessert|eats|tasty|yummy/i,
  ],
  ["printables", /printable|planner|worksheet|template/i],
  ["diy", /diy|craft|handmade|sewing|quilt/i],
  ["home", /home|decor|interior|garden/i],
];
export function guessCategory(username: string): Account["category"] {
  return guesses.find(([, words]) => words.test(username))?.[0] || "other";
}
export function newPinterestAccount(connection: Connection): Account {
  const username = connection.identity.replace(/^@/, "");
  return {
    id: crypto.randomUUID(),
    name: username,
    username,
    connection: connection.id,
    niche: "",
    general: true,
    category: guessCategory(username),
    source: "niche",
    website: "",
    pinsPerProduct: 3,
    pinsPerDay: 3,
    schedule: {
      mode: "varied",
      start: "09:00",
      end: "21:00",
      minSpacing: 120,
      spacingMode: "auto",
      times: [],
    },
    hours: [9, 15, 21],
    on: true,
  };
}
// Email alerts are a bonus. A missing or different Gmail never blocks posting.
export function emailReady(config: Config, connections: Connection[]) {
  const find = (id: string, service: string) =>
    connections.find(
      (c) => c.id === id && c.service === service && c.status === "ACTIVE",
    );
  const google = find(config.google, "google"),
    gmail = find(config.gmail, "gmail");
  return Boolean(
    gmail &&
    config.emailTo &&
    (!google?.identity ||
      !gmail.identity ||
      google.identity.toLowerCase() === gmail.identity.toLowerCase()),
  );
}
export const withoutMissingEmail = (
  config: Config,
  connections: Connection[],
): Config =>
  config.notifyEmail && !emailReady(config, connections)
    ? { ...config, notifyEmail: false }
    : config;
export function connectionsReady(
  config: Config,
  connections: Connection[],
  botReady: boolean,
) {
  const active = (id: string, service: string) =>
    connections.some(
      (c) => c.id === id && c.service === service && c.status === "ACTIVE",
    );
  return Boolean(
    active(config.google, "google") &&
    (!config.notifyEmail || emailReady(config, connections)) &&
    (!config.notifyTelegram ||
      (active(config.telegram, "telegram") && botReady)) &&
    config.accounts.length &&
    config.accounts.every((a) => active(a.connection, "pinterest")),
  );
}
