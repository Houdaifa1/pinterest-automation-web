import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
// The account a member works on stays chosen on every page of the automation.
// Each browser tab keeps its own, and a new tab starts with the last one used.
const key = (automationId: string) => `chosen-account:${automationId}`;
function remembered(automationId: string) {
  try {
    return (
      sessionStorage.getItem(key(automationId)) ||
      localStorage.getItem(key(automationId)) ||
      ""
    );
  } catch {
    return "";
  }
}
export function rememberAccount(automationId: string, accountId: string) {
  try {
    sessionStorage.setItem(key(automationId), accountId);
    localStorage.setItem(key(automationId), accountId);
  } catch {
    // Private windows can refuse storage. The address still carries the account.
  }
}
export function pickAccount(
  accounts: { id: string }[],
  ...wanted: (string | null | undefined)[]
) {
  return (
    wanted.find((id) => id && accounts.some((a) => a.id === id)) ||
    accounts[0]?.id ||
    ""
  );
}
export function useAccountChoice(
  automationId: string,
  accounts: { id: string }[],
  asked?: string,
) {
  const [params, setParams] = useSearchParams(),
    location = useLocation();
  const accountId = pickAccount(
    accounts,
    params.get("account"),
    asked,
    remembered(automationId),
  );
  useEffect(() => {
    if (accountId) rememberAccount(automationId, accountId);
  }, [automationId, accountId]);
  const choose = (next: string) => {
    rememberAccount(automationId, next);
    setParams(
      (old) => {
        old.set("account", next);
        return old;
      },
      { replace: true, state: location.state },
    );
  };
  return [accountId, choose] as const;
}
