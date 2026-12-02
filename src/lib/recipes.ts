import { PRESETS } from "./engine/presets";
import type { ColumnPair, ColumnRole, MatchConfig, PresetId, Rule } from "./engine/types";

export interface Recipe {
  id: string;
  name: string;
  preset: PresetId;
  config: MatchConfig;
  labelA: string;
  labelB: string;
  columnsA: string[];
  columnsB: string[];
  savedAt: string;
}

const KEY = "samesame.recipes.v1";
const FILE_FORMAT = "samesame-recipes";
const MAX_RECIPES = 50;

/** Recipes live in this browser only (localStorage). They hold settings, never row data. */
export function loadRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.map(validRecipe).filter((r): r is Recipe => r !== null) : [];
  } catch {
    return [];
  }
}

function store(list: Recipe[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage may be unavailable (private mode); recipes then last for this session only */
  }
}

function newId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function saveRecipe(r: Omit<Recipe, "id" | "savedAt">): Recipe {
  const recipe: Recipe = { ...r, id: newId(), savedAt: new Date().toISOString() };
  const list = loadRecipes().filter((x) => x.name !== r.name);
  store([recipe, ...list].slice(0, MAX_RECIPES));
  return recipe;
}

export function deleteRecipe(id: string) {
  store(loadRecipes().filter((r) => r.id !== id));
}

/** Columns a recipe needs that the loaded files do not have (pairs, rules and the combine column). */
export function missingColumns(r: Recipe, columnsA: string[], columnsB: string[]): string[] {
  const missing = new Set<string>();
  const need = (side: "a" | "b", col: string) => {
    if (!(side === "a" ? columnsA : columnsB).includes(col)) missing.add(`${side === "a" ? r.labelA : r.labelB}: ${col}`);
  };
  for (const p of r.config.pairs) {
    need("a", p.a);
    need("b", p.b);
  }
  for (const rule of r.config.rules) need(rule.side, rule.column);
  if (r.config.consolidate) need(r.config.consolidate.side, r.config.consolidate.column);
  return [...missing];
}

// ------------------------------------------------------------------ files, for sharing with colleagues

/** A JSON file with the given recipes, to send to a colleague or keep as a backup. */
export function recipesToFile(list: Recipe[]): string {
  return JSON.stringify({ format: FILE_FORMAT, version: 1, exportedAt: new Date().toISOString(), recipes: list }, null, 2);
}

/**
 * Read the recipes in a file made by recipesToFile. Everything is checked, because the file may
 * come from someone else: unknown presets, malformed pairs or rules make a recipe invalid.
 * Pure (no storage), so the command-line tool can use it too.
 */
export function parseRecipeFile(text: string): { recipes: Recipe[]; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This is not a SameSame recipe file.");
  }
  const list = Array.isArray(data) ? data : isObject(data) && data.format === FILE_FORMAT && Array.isArray(data.recipes) ? data.recipes : null;
  if (!list) throw new Error("This is not a SameSame recipe file.");
  const recipes = list.map(validRecipe).filter((r): r is Recipe => r !== null);
  return { recipes, skipped: list.length - recipes.length };
}

/** Add the valid recipes from a file to this browser (replacing ones with the same name). */
export function importRecipes(text: string): { added: number; skipped: number } {
  const { recipes, skipped } = parseRecipeFile(text);
  const names = new Set(recipes.map((r) => r.name));
  const kept = loadRecipes().filter((r) => !names.has(r.name));
  store([...recipes.map((r) => ({ ...r, id: newId() })), ...kept].slice(0, MAX_RECIPES));
  return { added: recipes.length, skipped };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const ROLES: ColumnRole[] = ["key", "amount", "date", "text", "compare"];

function validPair(v: unknown): ColumnPair | null {
  if (!isObject(v) || !isString(v.a) || !isString(v.b) || !ROLES.includes(v.role as ColumnRole)) return null;
  const pair: ColumnPair = { a: v.a, b: v.b, role: v.role as ColumnRole };
  if (isObject(v.tolerance)) {
    const t: ColumnPair["tolerance"] = {};
    for (const k of ["abs", "pct", "days", "similarity"] as const) if (typeof v.tolerance[k] === "number" && Number.isFinite(v.tolerance[k])) t[k] = v.tolerance[k] as number;
    pair.tolerance = t;
  }
  if (typeof v.weight === "number" && Number.isFinite(v.weight)) pair.weight = v.weight;
  for (const k of ["required", "bonusOnly", "matchSign"] as const) if (v[k] === true) pair[k] = true;
  if (v.dateOrder === "auto" || v.dateOrder === "dmy" || v.dateOrder === "mdy" || v.dateOrder === "ymd") pair.dateOrder = v.dateOrder;
  return pair;
}

function validRule(v: unknown): Rule | null {
  if (!isObject(v) || (v.side !== "a" && v.side !== "b") || !isString(v.column)) return null;
  if (v.kind === "stripPrefix" && isString(v.prefix)) return { kind: "stripPrefix", side: v.side, column: v.column, prefix: v.prefix };
  if (v.kind === "ignoreIfContains" && isString(v.value)) return { kind: "ignoreIfContains", side: v.side, column: v.column, value: v.value };
  if (v.kind === "ignoreIfEmpty") return { kind: "ignoreIfEmpty", side: v.side, column: v.column };
  return null;
}

function validRecipe(v: unknown): Recipe | null {
  if (!isObject(v) || !isString(v.name) || !v.name.trim() || !isObject(v.config)) return null;
  const preset = v.preset as PresetId;
  if (!PRESETS[preset]) return null;
  const c = v.config;
  if (!Array.isArray(c.pairs)) return null;
  const pairs = c.pairs.map(validPair);
  const rules = Array.isArray(c.rules) ? c.rules.map(validRule) : [];
  if (pairs.some((p) => p === null) || rules.some((r) => r === null)) return null;
  let groups: MatchConfig["groups"] = null;
  if (isObject(c.groups) && (c.groups.side === "a" || c.groups.side === "b" || c.groups.side === "both") && typeof c.groups.maxSize === "number") {
    groups = { side: c.groups.side, maxSize: Math.max(2, Math.min(8, Math.round(c.groups.maxSize))), ...(c.groups.anyParty === true ? { anyParty: true } : {}) };
  }
  let consolidate: MatchConfig["consolidate"] = null;
  if (isObject(c.consolidate) && (c.consolidate.side === "a" || c.consolidate.side === "b") && isString(c.consolidate.column)) {
    consolidate = { side: c.consolidate.side, column: c.consolidate.column };
  }
  const threshold = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 1 ? x : undefined);
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter(isString) : []);
  return {
    id: isString(v.id) ? v.id : newId(),
    name: v.name.trim().slice(0, 120),
    preset,
    config: {
      preset,
      pairs: pairs as ColumnPair[],
      rules: rules as Rule[],
      groups,
      consolidate,
      matchThreshold: threshold(c.matchThreshold),
      reviewThreshold: threshold(c.reviewThreshold),
    },
    labelA: isString(v.labelA) ? v.labelA : PRESETS[preset].labelA,
    labelB: isString(v.labelB) ? v.labelB : PRESETS[preset].labelB,
    columnsA: strings(v.columnsA),
    columnsB: strings(v.columnsB),
    savedAt: isString(v.savedAt) ? v.savedAt : new Date().toISOString(),
  };
}
