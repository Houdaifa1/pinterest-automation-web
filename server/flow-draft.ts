// Activepieces opens a draft as soon as someone presses Test or touches a step, so a
// draft often holds no real change. This compares only what a flow does.
const parts = [
  "name",
  "displayName",
  "type",
  "skip",
  "nextAction",
  "firstLoopAction",
  "onSuccessAction",
  "onFailureAction",
  "children",
];
const testOnly = new Set([
  "sampleData",
  "sampleDataSettings",
  "inputUiInfo",
  "propertySettings",
  "lastTestDate",
  // The editor adds this to code steps by itself.
  "useDeno",
]);
function meaning(step: any): any {
  if (!step || typeof step !== "object") return step ?? null;
  if (Array.isArray(step)) return step.map(meaning);
  const out: Record<string, unknown> = {};
  for (const key of parts)
    if (step[key] !== undefined && step[key] !== null)
      out[key] = typeof step[key] === "object" ? meaning(step[key]) : step[key];
  if (step.settings)
    out.settings = Object.fromEntries(
      Object.entries(step.settings).filter(([key]) => !testOnly.has(key)),
    );
  return out;
}
const ordered = (value: any): any =>
  Array.isArray(value)
    ? value.map(ordered)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, ordered(value[key])]),
        )
      : value;
export function sameFlow(draft: any, live: any) {
  return Boolean(
    draft &&
    live &&
    JSON.stringify(ordered(meaning(draft))) ===
      JSON.stringify(ordered(meaning(live))),
  );
}
