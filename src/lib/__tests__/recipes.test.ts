import { beforeEach, describe, expect, it } from "vitest";
import { importRecipes, loadRecipes, missingColumns, recipesToFile, saveRecipe, type Recipe } from "../recipes";

beforeEach(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
});

const base: Omit<Recipe, "id" | "savedAt"> = {
  name: "Razorpay vs Shopify",
  preset: "payouts-orders",
  labelA: "Orders",
  labelB: "Payouts",
  columnsA: ["Order ID", "Amount"],
  columnsB: ["order-id", "amount"],
  config: {
    preset: "payouts-orders",
    pairs: [{ a: "Order ID", b: "order-id", role: "key" }, { a: "Amount", b: "amount", role: "amount", tolerance: { abs: 1, pct: 5 } }],
    groups: null,
    rules: [{ kind: "ignoreIfEmpty", side: "b", column: "amount" }],
    consolidate: { side: "b", column: "order-id" },
    matchThreshold: 0.8,
  },
};

describe("recipe files", () => {
  it("round-trips through a file", () => {
    saveRecipe(base);
    const file = recipesToFile(loadRecipes());
    localStorage.removeItem("samesame.recipes.v1");
    expect(importRecipes(file)).toEqual({ added: 1, skipped: 0 });
    const [r] = loadRecipes();
    expect(r.name).toBe(base.name);
    expect(r.config).toEqual(base.config);
  });

  it("replaces a recipe with the same name instead of duplicating it", () => {
    saveRecipe(base);
    importRecipes(recipesToFile(loadRecipes()));
    expect(loadRecipes()).toHaveLength(1);
  });

  it("skips invalid recipes and rejects files that are not recipe files", () => {
    const file = JSON.stringify({
      format: "samesame-recipes",
      version: 1,
      recipes: [
        { ...base, preset: "no-such-preset" },
        { ...base, name: "bad pair", config: { ...base.config, pairs: [{ a: "x", b: "y", role: "evil" }] } },
        { ...base, name: "bad rule", config: { ...base.config, rules: [{ kind: "runScript", side: "a", column: "x" }] } },
        { ...base, name: "ok" },
      ],
    });
    expect(importRecipes(file)).toEqual({ added: 1, skipped: 3 });
    expect(() => importRecipes("{ not json")).toThrow(/not a SameSame recipe file/);
    expect(() => importRecipes(JSON.stringify({ hello: "world" }))).toThrow(/not a SameSame recipe file/);
  });

  it("drops unknown fields from imported recipes", () => {
    const file = JSON.stringify([{ ...base, config: { ...base.config, pairs: [{ ...base.config.pairs[0], __proto__x: 1, script: "x" }] } }]);
    importRecipes(file);
    expect(Object.keys(loadRecipes()[0].config.pairs[0]).sort()).toEqual(["a", "b", "role"]);
  });

  it("lists every column a recipe needs, including rules and the combine column", () => {
    const r = saveRecipe(base);
    expect(missingColumns(r, ["Order ID", "Amount"], ["order-id"])).toEqual(["Payouts: amount"]);
    expect(missingColumns(r, ["Order ID", "Amount"], ["order-id", "amount"])).toEqual([]);
  });
});
