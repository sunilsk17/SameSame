"use client";
import type { MatchConfig, PresetId } from "./engine/types";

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

/** Recipes live in this browser only (localStorage). They hold settings, never row data. */
export function loadRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Recipe[]) : [];
    return Array.isArray(list) ? list : [];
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

export function saveRecipe(r: Omit<Recipe, "id" | "savedAt">): Recipe {
  const recipe: Recipe = { ...r, id: Math.random().toString(36).slice(2, 10), savedAt: new Date().toISOString() };
  const list = loadRecipes().filter((x) => x.name !== r.name);
  store([recipe, ...list].slice(0, 50));
  return recipe;
}

export function deleteRecipe(id: string) {
  store(loadRecipes().filter((r) => r.id !== id));
}

/** Columns a recipe needs that the loaded files do not have. */
export function missingColumns(r: Recipe, columnsA: string[], columnsB: string[]): string[] {
  const missing: string[] = [];
  for (const p of r.config.pairs) {
    if (!columnsA.includes(p.a)) missing.push(`${r.labelA}: ${p.a}`);
    if (!columnsB.includes(p.b)) missing.push(`${r.labelB}: ${p.b}`);
  }
  return missing;
}
