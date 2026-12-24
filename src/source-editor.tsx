import { useState } from "react";
import { Plus, X } from "lucide-react";
import { api, ApiError } from "./api";

export const automatic = (s: any) =>
  ["category", "catalog"].includes(s.kind) &&
  (s.selection === "auto" ||
    (!s.selection && s.kind === "catalog" && !s.products.length));
export const sourceTotal = (sources: any[]) =>
  sources.reduce(
    (n, s) =>
      n +
      (s.kind === "free" || s.kind === "product" || automatic(s)
        ? Number(s.count) + (automatic(s) ? Number(s.categoryCount) : 0)
        : s.products.length * Number(s.perProduct) + Number(s.categoryCount)),
    0,
  );
export const requestSource = ({
  id,
  manual,
  discovered,
  notice,
  scanUnavailable,
  ...s
}: any) =>
  automatic(s) ? { ...s, selection: "auto", products: [], perProduct: 3 } : s;
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function SourceEditor({
  automationId,
  sources,
  setSources,
  setError,
}: {
  automationId: string;
  sources: any[];
  setSources: (update: (sources: any[]) => any[]) => void;
  setError: (error: unknown) => void;
}) {
  const [scanning, setScanning] = useState<string | null>(null);
  const change = (id: string, patch: any) =>
    setSources((ss) => ss.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  return (
    <>
      <div className="source-stack">
        {sources.map((s, index) => (
          <article className="panel source-row" key={s.id}>
            <div className="section-heading">
              <span className="eyebrow">Source {index + 1}</span>
              <button
                aria-label={`Remove source ${index + 1}`}
                onClick={() =>
                  setSources((ss) => ss.filter((x) => x.id !== s.id))
                }
              >
                <X size={16} />
              </button>
            </div>
            <div className="form-grid">
              <Field label="Make pins for">
                <select
                  value={s.kind}
                  onChange={(e) =>
                    change(s.id, {
                      kind: e.target.value,
                      products: [],
                      discovered: [],
                      notice: "",
                    })
                  }
                >
                  <option value="free">Without links</option>
                  <option value="product">One product</option>
                  <option value="category">A category</option>
                  <option value="catalog">My website or store</option>
                </select>
              </Field>
              {(["free", "product"].includes(s.kind) || automatic(s)) && (
                <Field label="Number of pins">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={s.count}
                    onChange={(e) =>
                      change(s.id, {
                        count:
                          e.target.value === "" ? "" : Number(e.target.value),
                      })
                    }
                  />
                </Field>
              )}
            </div>
            {s.kind !== "free" && (
              <Field
                label={
                  s.kind === "product"
                    ? "Exact product link"
                    : s.kind === "category"
                      ? "Category link"
                      : "Website or store link"
                }
              >
                <input
                  type="url"
                  placeholder="https://"
                  value={s.url}
                  maxLength={2048}
                  onChange={(e) =>
                    change(s.id, {
                      url: e.target.value,
                      products: [],
                      discovered: [],
                      notice: "",
                      scanUnavailable: false,
                    })
                  }
                />
              </Field>
            )}
            {["category", "catalog"].includes(s.kind) && (
              <>
                <Field label="Product selection">
                  <select
                    value={automatic(s) ? "auto" : "manual"}
                    onChange={(e) => {
                      setError(null);
                      change(s.id, { selection: e.target.value });
                    }}
                  >
                    <option value="auto">Choose products for me</option>
                    <option value="manual">I will choose products</option>
                  </select>
                </Field>
                {automatic(s) ? (
                  <>
                    <p className="inline-help">
                      Research the catalog and choose relevant newer products
                      and proven favorites. Each pin links to its own product.
                    </p>
                    <Field
                      label={
                        s.kind === "category"
                          ? "Extra category overview pins"
                          : "Extra store overview pins"
                      }
                    >
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={s.categoryCount}
                        onChange={(e) =>
                          change(s.id, {
                            categoryCount:
                              e.target.value === ""
                                ? ""
                                : Number(e.target.value),
                          })
                        }
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <div className="button-row">
                      <button
                        disabled={scanning !== null || !s.url}
                        onClick={async () => {
                          setScanning(s.id);
                          setError(null);
                          try {
                            const r = await api(
                              `/api/automations/${automationId}/catalog`,
                              "POST",
                              { url: s.url, kind: s.kind },
                            );
                            change(s.id, {
                              discovered: r.products,
                              notice: r.notice,
                              scanUnavailable: false,
                            });
                          } catch (e) {
                            if (
                              s.kind === "catalog" &&
                              e instanceof ApiError &&
                              [
                                "shop_access",
                                "source_unavailable",
                                "catalog_empty",
                              ].includes(e.code)
                            )
                              change(s.id, {
                                notice:
                                  "This store could not be scanned here. Use automatic research, or add individual product links below.",
                                scanUnavailable: true,
                              });
                            else setError(e);
                          } finally {
                            setScanning(null);
                          }
                        }}
                      >
                        {scanning === s.id
                          ? "Finding links…"
                          : "Find product links"}
                      </button>
                      <span className="muted">
                        {s.products.length} selected
                      </span>
                    </div>
                    {s.notice && <p className="inline-help">{s.notice}</p>}
                    {s.scanUnavailable && (
                      <button
                        onClick={() => {
                          setError(null);
                          change(s.id, {
                            selection: "auto",
                            scanUnavailable: false,
                          });
                        }}
                      >
                        Use automatic research
                      </button>
                    )}
                    {s.discovered?.length > 0 && (
                      <div className="product-choices">
                        {s.discovered.map((p: any) => (
                          <label className="check-row" key={p.url}>
                            <input
                              type="checkbox"
                              checked={s.products.some(
                                (x: any) => x.url === p.url,
                              )}
                              onChange={(e) =>
                                change(s.id, {
                                  products: e.target.checked
                                    ? [...s.products, p]
                                    : s.products.filter(
                                        (x: any) => x.url !== p.url,
                                      ),
                                })
                              }
                            />
                            <span>
                              {p.title}
                              <small>{p.url}</small>
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                    <Field label="Product links (one per line)">
                      <textarea
                        rows={3}
                        placeholder="Add missing product links here"
                        value={s.manual || ""}
                        onChange={(e) => {
                          const manual = e.target.value;
                          const oldManual = (s.manual || "")
                            .split(/\n/)
                            .map((x: string) => x.trim());
                          const kept = s.products.filter(
                            (p: any) => !oldManual.includes(p.url),
                          );
                          const urls = [
                            ...new Set(
                              manual
                                .split(/\n/)
                                .map((x) => x.trim())
                                .filter(Boolean),
                            ),
                          ];
                          change(s.id, {
                            manual,
                            products: [
                              ...kept,
                              ...urls
                                .filter(
                                  (url) =>
                                    !kept.some((p: any) => p.url === url),
                                )
                                .map((url) => ({ url, title: "" })),
                            ],
                          });
                        }}
                      />
                    </Field>
                    <div className="form-grid">
                      <Field label="Pins for each selected product">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={s.perProduct}
                          onChange={(e) =>
                            change(s.id, {
                              perProduct:
                                e.target.value === ""
                                  ? ""
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </Field>
                      <Field
                        label={
                          s.kind === "category"
                            ? "Pins for the whole category"
                            : "Pins for the store overview"
                        }
                      >
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={s.categoryCount}
                          onChange={(e) =>
                            change(s.id, {
                              categoryCount:
                                e.target.value === ""
                                  ? ""
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </Field>
                    </div>
                    <p className="inline-help">
                      Product pins link to each product. Overview pins link to
                      this {s.kind === "category" ? "category" : "store"}.
                    </p>
                  </>
                )}
              </>
            )}
          </article>
        ))}
      </div>
      <button
        onClick={() =>
          setSources((ss) => [
            ...ss,
            {
              id: crypto.randomUUID(),
              kind: "product",
              count: 5,
              url: "",
              products: [],
              perProduct: 3,
              categoryCount: 0,
            },
          ])
        }
      >
        <Plus size={16} />
        Add another source
      </button>
    </>
  );
}
