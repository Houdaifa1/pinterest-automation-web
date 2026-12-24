import { expect, it } from "vitest";
import { pickAccount } from "../src/account-choice";
import { promptProgress } from "../src/prompt-list";
const accounts = [{ id: "first" }, { id: "second" }, { id: "third" }];
it("keeps the chosen account and only falls back when it is gone", () => {
  expect(pickAccount(accounts, null, undefined, "second")).toBe("second");
  // The address wins over what was remembered.
  expect(pickAccount(accounts, "third", undefined, "second")).toBe("third");
  expect(pickAccount(accounts, "removed", undefined, "second")).toBe("second");
  expect(pickAccount(accounts, "removed", "", "")).toBe("first");
  expect(pickAccount([], "third")).toBe("");
});
it("says how far the pins of a prompt are", () => {
  expect(promptProgress({ total: 10 })).toBe("");
  expect(promptProgress({ total: 10, made: 6 })).toBe(
    "6 of 10 in your queue so far",
  );
  expect(promptProgress({ total: 10, made: 10, posted: 3 })).toBe(
    "All 10 are in your queue, 3 posted",
  );
  expect(promptProgress({ total: 10, made: 10, posted: 10 })).toBe(
    "All 10 posted",
  );
  expect(promptProgress({ total: 1, made: 1 })).toBe("It is in your queue");
});
