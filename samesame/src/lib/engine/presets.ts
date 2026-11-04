import type { ColumnRole, GroupOptions, PresetId, Tolerance } from "./types";

export interface PresetDef {
  id: PresetId;
  title: string;
  /** One line for cards and dropdowns. */
  blurb: string;
  labelA: string;
  labelB: string;
  /** How many column pairs of each role to suggest automatically. */
  limits: Record<Exclude<ColumnRole, "compare">, number>;
  tolerance: Partial<Record<ColumnRole, Tolerance>>;
  required: Partial<Record<ColumnRole, boolean>>;
  bonusOnly: Partial<Record<ColumnRole, boolean>>;
  groups: GroupOptions | null;
  matchThreshold: number;
  reviewThreshold: number;
}

export const PRESETS: Record<PresetId, PresetDef> = {
  "missing-rows": {
    id: "missing-rows",
    title: "Find missing rows",
    blurb: "Which rows are in one file but not the other, matched on an ID, email or name.",
    labelA: "List A",
    labelB: "List B",
    limits: { key: 2, amount: 0, date: 0, text: 1 },
    tolerance: { text: { similarity: 0.9 } },
    required: {},
    bonusOnly: {},
    groups: null,
    matchThreshold: 0.85,
    reviewThreshold: 0.6,
  },
  "payments-invoices": {
    id: "payments-invoices",
    title: "Match payments to invoices",
    blurb: "Pair each payment with its invoice, even when one payment covers several invoices.",
    labelA: "Invoices",
    labelB: "Payments",
    limits: { key: 1, amount: 1, date: 1, text: 1 },
    tolerance: { amount: { abs: 1, pct: 0 }, date: { days: 45 }, text: { similarity: 0.8 } },
    required: { amount: true },
    bonusOnly: { key: true },
    groups: { side: "both", maxSize: 5 },
    matchThreshold: 0.82,
    reviewThreshold: 0.6,
  },
  "payouts-orders": {
    id: "payouts-orders",
    title: "Reconcile payouts with orders",
    blurb: "Check every order was settled by Stripe, Razorpay, PayPal or a marketplace, net of fees.",
    labelA: "Orders",
    labelB: "Payouts",
    limits: { key: 1, amount: 1, date: 1, text: 0 },
    tolerance: { amount: { abs: 1, pct: 5 }, date: { days: 14 } },
    required: {},
    bonusOnly: {},
    groups: { side: "a", maxSize: 6 },
    matchThreshold: 0.8,
    reviewThreshold: 0.6,
  },
  names: {
    id: "names",
    title: "Match two lists of people",
    blurb: "Fuzzy-match names (and emails or phones) to see who registered but has not paid.",
    labelA: "Expected",
    labelB: "Received",
    limits: { key: 1, amount: 0, date: 0, text: 1 },
    tolerance: { text: { similarity: 0.85 } },
    required: {},
    bonusOnly: {},
    groups: null,
    matchThreshold: 0.82,
    reviewThreshold: 0.6,
  },
  versions: {
    id: "versions",
    title: "Compare two versions",
    blurb: "Line up two versions of the same sheet by ID and show every changed cell.",
    labelA: "Old version",
    labelB: "New version",
    limits: { key: 2, amount: 0, date: 0, text: 0 },
    tolerance: {},
    required: { key: true },
    bonusOnly: {},
    groups: null,
    matchThreshold: 0.9,
    reviewThreshold: 0.9,
  },
};

export const PRESET_ORDER: PresetId[] = ["payments-invoices", "payouts-orders", "missing-rows", "names", "versions"];
