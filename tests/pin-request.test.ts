import { expect, it } from "vitest";
import { linksFromSources, sourcesFromLinks } from "../shared/pin-request";
import { planSources } from "../server/batch-plan";

const dish = "https://food.example.com/recipes/lemon-pasta",
  hats = "https://shop.example.com/collections/hats",
  shop = "https://www.etsy.com/shop/ExampleCreator";
it("turns pasted links and one amount into a valid request", () => {
  expect(planSources(sourcesFromLinks([], 10)).destinations).toEqual([
    { kind: "no link", count: 10, url: "" },
  ]);
  const mixed = planSources(sourcesFromLinks([dish, hats, shop], 10));
  expect(mixed.total).toBe(10);
  expect(mixed.destinations.map((d) => d.count)).toEqual([4, 3, 3]);
  expect(mixed.destinations.map((d) => d.scope)).toEqual([
    undefined,
    "category",
    "catalog",
  ]);
  expect(
    planSources(sourcesFromLinks([dish, hats, shop], 1)).destinations.map(
      (d) => d.count,
    ),
  ).toEqual([1, 1, 1]);
  expect(sourcesFromLinks([dish], 4, { [dish]: "category" })[0]).toMatchObject({
    kind: "category",
    selection: "auto",
  });
  for (const bad of [0, -2, 1.5, NaN])
    expect(sourcesFromLinks([dish], bad)).toEqual([]);
});
it("opens a saved request in the simple form only when nothing is lost", () => {
  const saved = sourcesFromLinks([dish, hats], 7);
  expect(linksFromSources(saved)).toEqual({
    links: [dish, hats],
    count: 7,
    kinds: { [dish]: "product", [hats]: "category" },
  });
  expect(linksFromSources(sourcesFromLinks([], 5))).toEqual({
    links: [],
    count: 5,
    kinds: {},
  });
  expect(linksFromSources([])).toBeNull();
  expect(
    linksFromSources([
      { ...saved[0], count: 1 },
      { ...saved[1], count: 6 },
    ]),
  ).toBeNull();
  expect(linksFromSources([saved[0], ...sourcesFromLinks([], 2)])).toBeNull();
  expect(
    linksFromSources([
      {
        ...saved[1],
        selection: undefined,
        products: [{ url: dish, title: "" }],
      },
    ]),
  ).toBeNull();
  expect(linksFromSources([{ ...saved[1], categoryCount: 2 }])).toBeNull();
});
