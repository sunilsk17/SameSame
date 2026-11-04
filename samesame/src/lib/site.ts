export const SITE = {
  name: "SameSame",
  tagline: "Two spreadsheets in. Every match, gap and mismatch out. Nothing uploaded.",
  description:
    "Compare and reconcile two Excel or CSV files in your browser: match payments to invoices, payouts to orders and messy lists of names, with a reason for every match. Your data never leaves your computer.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "",
};

/** Prefix for files in /public when the site is served from a sub-path. */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
