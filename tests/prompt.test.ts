import { expect, it } from "vitest";
import { planSources, researchPrompt } from "../server/batch-plan";
import { chooseGuides, guides } from "../server/pin-creative-direction";
// The engine's own limits and column names, so the prompt cannot drift from them.
import engine from "../engine/src/lib.js?raw";

const batchId = "7aa60b24-4e3c-4d7b-ad8c-1e810f16882c",
  link = "https://site.example.test/api/batch-ready/id/token";
function prompt(
  account: { niche?: string; category: string },
  sources: unknown[],
  notes = "",
) {
  return researchPrompt(
    {
      batch: { ...planSources(sources), notes },
      account: { name: "My Account", username: "MyAccount", ...account },
      config: { botEmail: "bot@example.test" },
      sheetUrl: "https://docs.google.com/spreadsheets/d/testsheet/edit",
    },
    batchId,
    [],
    link,
  );
}
const crochet = { niche: "crochet", category: "crochet" },
  food = { niche: "Moroccan family recipes", category: "food" },
  one = (url: string, count = 1) => ({ kind: "product", url, count });

it("tells the creator the exact names the posting engine looks for", () => {
  const text = prompt(crochet, [one("https://shop.example.com/crochet-hat")]);
  const list = (name: string) =>
    [
      ...engine
        .match(new RegExp(`const ${name} = \\[([^\\]]+)\\]`))![1]
        .matchAll(/'([^']+)'/g),
    ].map((x) => x[1]);
  for (const column of [
    ...list("PIN_INPUT_COLUMNS"),
    ...list("PIN_MEMORY_COLUMNS"),
    ...list("PIN_MANAGED_COLUMNS"),
  ])
    expect(text).toContain(column);
  const prefix = (name: string) =>
    engine.match(new RegExp(`const ${name} = '([^']+)'`))![1];
  expect(text).toContain(`"${prefix("PINS_TAB_PREFIX")}My Account"`);
  expect(text).toContain(`"${prefix("IMAGES_FOLDER_PREFIX")}My Account"`);
  expect(text).toContain(`Pin ID: ${batchId}-01`);
  expect(text).toContain(`Batch: ${batchId}`);
  expect(text).toContain("myaccount-7aa60b24-01-short-topic.jpg");
  expect(text).toContain("Media type: Image");
  expect(text).toContain("Status Planned");
  expect(text).toContain("under 800 characters");
  expect(text).toContain(link);
});
it("gives crochet and recipe accounts their own detailed guide", () => {
  const hat = prompt(crochet, [one("https://shop.example.com/hat", 6)]);
  expect(hat).toContain("CONTENT GUIDE: CROCHET AND KNITTING");
  expect(hat).not.toContain("CONTENT GUIDE: FOOD");
  expect(hat).toContain("single stitches you can count");
  const dish = prompt(food, [one("https://food.example.com/tagine", 6)]);
  expect(dish).toContain("CONTENT GUIDE: FOOD AND RECIPES");
  expect(dish).not.toContain("CONTENT GUIDE: CROCHET");
  expect(dish).toContain("Never show an ingredient the recipe does not use");
  expect(dish).toContain("Never claim you tested it");
});
it("adds the recipe guide when a crochet account asks for one recipe link", () => {
  const text = prompt(crochet, [
    one("https://shop.example.com/crochet-beret"),
    one("https://food.example.com/lemon-chicken-recipe"),
  ]);
  expect(text).toContain("CONTENT GUIDE: CROCHET AND KNITTING");
  expect(text).toContain("CONTENT GUIDE: FOOD AND RECIPES");
});
it("picks the right guide for every kind of member", () => {
  const pick = (niche: string, category = "other") =>
    chooseGuides({ niche, category }, []);
  expect(pick("amigurumi animals")).toEqual(["crochet"]);
  expect(pick("patrones de ganchillo")).toEqual(["crochet"]);
  expect(pick("easy weeknight dinners")).toEqual(["food"]);
  expect(pick("وصفات مغربية")).toEqual(["food"]);
  expect(pick("1st grade worksheets")).toEqual(["printables"]);
  expect(pick("small living room ideas")).toEqual(["home"]);
  expect(pick("diy paper flowers")).toEqual(["diy"]);
  expect(pick("wild animals and nature")).toEqual(["other"]);
  expect(pick("", "food")).toEqual(["food"]);
  expect(pick("crochet, recipes and home decor")).toHaveLength(2);
  // An unknown saved category must not break the request.
  expect(pick("", "something new")).toEqual(["other"]);
});
it("gives every kind of account an equally complete guide", () => {
  for (const [name, text] of Object.entries(guides)) {
    const formats = text.match(/^[A-Z]\d+ /gm) || [];
    expect([name, new Set(formats).size]).toEqual([name, 10]);
    expect(text.length).toBeGreaterThan(1900);
    expect(text).toMatch(/Keep the (same|exact)/);
    for (const part of [
      "Read first:",
      "Reject",
      "Headlines that work:",
      "Description facts:",
      "Boards:",
      "30 to 60 days ahead",
    ])
      expect([name, part, text.includes(part)]).toEqual([name, part, true]);
  }
});
it("stays short enough to follow, for every kind of request", () => {
  for (const account of [
    crochet,
    food,
    { niche: "", category: "home" },
    { niche: "", category: "printables" },
    { niche: "", category: "diy" },
    { niche: "", category: "other" },
  ])
    for (const sources of [
      [{ kind: "free", count: 40 }],
      [{ kind: "catalog", url: "https://shop.example.com/", count: 40 }],
      [
        one("https://a.example.com/crochet-hat", 20),
        one("https://b.example.com/soup-recipe", 20),
      ],
    ]) {
      const text = prompt(account, sources);
      expect(text.length).toBeLessThan(17000);
      expect(text).not.toMatch(/undefined|\[object|NaN|null/);
      // Every numbered step appears once, in order.
      const steps = [...text.matchAll(/^(\d)\. [A-Z][a-z]/gm)].map(
        (x) => +x[1],
      );
      expect(steps.slice(-9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
});
it("asks for one pin in the singular and keeps no-link pins free of offers", () => {
  const text = prompt(food, [{ kind: "free", count: 1 }]);
  expect(text).toMatch(/^CREATE 1 FINISHED PINTEREST PIN\n/);
  expect(text).toContain("CONTENT WITHOUT DESTINATION LINKS");
  expect(text).toContain("two reliable sources");
});
it("gives requests saved in the older format the same new prompt", () => {
  const text = researchPrompt(
    {
      batch: {
        lines: [
          { kind: "link", url: "https://shop.example.com/hat", count: 2 },
          { kind: "next", count: 2, perRound: 5 },
          { kind: "free", count: 1 },
        ],
      },
      account: {
        name: "profile",
        username: "@profile",
        category: "crochet",
        link: "https://shop.example.com/",
      },
      config: {},
      sheetUrl: "https://docs.google.com/spreadsheets/d/testsheet/edit",
    },
    batchId,
    [],
  );
  expect(text).toMatch(/^CREATE 13 FINISHED PINTEREST PINS\n/);
  expect(text).toContain("https://www.pinterest.com/profile/");
  expect(text).toContain(
    "10 × research-selected products: https://shop.example.com/",
  );
  expect(text).not.toContain("private link");
});
