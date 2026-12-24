import { expect, it } from "vitest";
import { linkKind, splitLinks, tidyLink, validLink } from "../shared/link-kind";

it("guesses what a pasted link shows", () => {
  const cases: Record<string, string> = {
    "": "free",
    "https://www.etsy.com/listing/123/crochet-hat": "product",
    "https://www.etsy.com/shop/ExampleCreator": "catalog",
    "https://www.etsy.com/uk/shop/ExampleCreator?section_id=9": "category",
    "https://examplecreator.gumroad.com/": "catalog",
    "https://examplecreator.gumroad.com/l/planner": "product",
    "https://www.teacherspayteachers.com/store/example": "catalog",
    "https://www.teacherspayteachers.com/Product/Fractions-1": "product",
    "https://food.example.com": "catalog",
    "https://food.example.com/recipes/": "catalog",
    "https://food.example.com/recipes/lemon-chicken-pasta": "product",
    "https://food.example.com/category/dinner/": "category",
    "https://shop.example.com/collections/hats": "category",
    "https://shop.example.com/collections/all": "catalog",
    "https://shop.example.com/collections/hats/products/beret": "product",
    "food.example.com/lemon-chicken-pasta/": "product",
  };
  for (const [link, kind] of Object.entries(cases))
    expect([link, linkKind(link)]).toEqual([link, kind]);
});
it("repairs and splits pasted links", () => {
  expect(tidyLink(" www.example.com/a ")).toBe("https://www.example.com/a");
  expect(tidyLink("http://example.com/a")).toBe("https://example.com/a");
  expect(
    splitLinks(
      "https://a.example.com/1\nb.example.com/2, https://a.example.com/1",
    ),
  ).toEqual(["https://a.example.com/1", "https://b.example.com/2"]);
  expect(
    splitLinks(
      "Ribbed beret https://a.example.com/hat\n\nmy shop\nhttp://b.example.com",
    ),
  ).toEqual(["https://a.example.com/hat", "my shop", "https://b.example.com"]);
  expect(validLink("https://example.com/a")).toBe(true);
  for (const bad of ["hello", "https://localhost/a", "ftp://example.com"])
    expect(validLink(bad)).toBe(false);
});
