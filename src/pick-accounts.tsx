import type { Account, Config, Connection } from "./types";
import { translate } from "./i18n";
import { newPinterestAccount } from "./setup";
import { spreadHours } from "../engine/panel/generator.js";

export const categories = [
  "crochet",
  "food",
  "home",
  "printables",
  "diy",
  "other",
] as const;
export function CategorySelect({
  value,
  onChange,
  label = "What does it post about?",
}: {
  value: Account["category"];
  onChange: (category: Account["category"]) => void;
  label?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Account["category"])}
      >
        {categories.map((c) => (
          <option key={c} value={c}>
            {translate("en", c)}
          </option>
        ))}
      </select>
    </label>
  );
}
// Every Pinterest login found in Activepieces. Tick it, say what it is about.
export function PickAccounts({
  draft,
  edit,
  connections,
}: {
  draft: Config;
  edit: (config: Config) => void;
  connections: Connection[];
}) {
  const found = connections.filter(
    (c) => c.service === "pinterest" && c.status === "ACTIVE",
  );
  const change = (id: string, patch: Partial<Account>) =>
    edit({
      ...draft,
      accounts: draft.accounts.map((a) =>
        a.id === id ? { ...a, ...patch } : a,
      ),
    });
  return (
    <div className="pick-accounts">
      {found.map((c) => {
        const account = draft.accounts.find((a) => a.connection === c.id);
        return (
          <div className="pick-account" key={c.id}>
            <label className="check-row">
              <input
                type="checkbox"
                checked={Boolean(account)}
                onChange={(e) =>
                  edit({
                    ...draft,
                    accounts: e.target.checked
                      ? [...draft.accounts, newPinterestAccount(c)]
                      : draft.accounts.filter((a) => a.connection !== c.id),
                  })
                }
              />
              <span className="pinterest-mark">P</span>
              <bdi>@{(c.identity || c.label).replace(/^@/, "")}</bdi>
            </label>
            {account && (
              <div className="form-grid">
                <CategorySelect
                  value={account.category}
                  onChange={(category) => change(account.id, { category })}
                />
                <label className="field">
                  <span>Pins each day</span>
                  <select
                    value={account.pinsPerDay}
                    onChange={(e) => {
                      const pinsPerDay = Number(e.target.value);
                      change(account.id, {
                        pinsPerDay,
                        hours: spreadHours(pinsPerDay),
                      });
                    }}
                  >
                    {[...new Set([1, 2, 3, 5, 8, 10, 12, account.pinsPerDay])]
                      .sort((a, b) => a - b)
                      .map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
