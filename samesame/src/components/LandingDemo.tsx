"use client";
import { useEffect, useMemo, useState } from "react";
import { autoConfig, runMatch, type Table } from "@/lib/engine";
import { cellToString } from "@/lib/engine/normalize";
import { BUCKET_STYLE, bucketLabel } from "./buckets";

// A tiny, real run of the engine in your browser when the page loads.
const invoices: Table = {
  name: "invoices",
  columns: ["Invoice No", "Customer", "Date", "Amount"],
  rows: [
    ["INV-1041", "Acme Traders Pvt Ltd", "01/04/2026", "10,000.00"],
    ["INV-1042", "Bright Foods", "02/04/2026", "5,000.00"],
    ["INV-1043", "Bright Foods", "03/04/2026", "2,500.00"],
    ["INV-1044", "Lotus Pharma", "04/04/2026", "1,234.56"],
    ["INV-1045", "Delta Motors", "05/04/2026", "7,777.00"],
  ],
};
const payments: Table = {
  name: "payments",
  columns: ["Paid On", "Payer", "Amount", "Reference"],
  rows: [
    ["10-Apr-2026", "ACME TRADERS", "10000", "INV1041"],
    ["12-Apr-2026", "Bright Foods Ltd", "7500.00", "NEFT 88231"],
    ["07-Apr-2026", "Lotus Pharma", "1234.16", ""],
    ["09-Apr-2026", "R. Kumar", "999.00", "UPI 5521"],
  ],
};

export function LandingDemo() {
  const res = useMemo(() => runMatch(invoices, payments, autoConfig(invoices, payments, "payments-invoices")), []);
  // The result is deterministic, but timing differs between build and browser, so show it after mount.
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    const t0 = performance.now();
    runMatch(invoices, payments, autoConfig(invoices, payments, "payments-invoices"));
    setMs(Math.max(1, Math.round(performance.now() - t0)));
  }, []);
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm" data-testid="landing-demo">
      <div className="mb-3 flex items-center justify-between text-xs text-muted">
        <span>5 invoices ↔ 4 payments</span>
        <span>{ms === null ? "computed by the real engine" : `computed live in your browser in ${ms} ms`}</span>
      </div>
      <ul className="space-y-2">
        {res.rows.map((r, i) => {
          const s = BUCKET_STYLE[r.bucket];
          return (
            <li key={i} className={`rounded-lg p-2.5 text-sm ${s.soft}`}>
              <div className={`flex items-center gap-2 text-xs font-semibold ${s.text}`}>
                <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
                {bucketLabel(r.bucket, "invoices", "payments")}
              </div>
              <div className="mt-1 text-fg">
                {r.aRows.map((x) => `${cellToString(invoices.rows[x][0])} (${cellToString(invoices.rows[x][3])})`).join(" + ") || "—"}
                <span className="text-muted"> ↔ </span>
                {r.bRows.map((x) => `${cellToString(payments.rows[x][1])} ${cellToString(payments.rows[x][2])}`).join(" + ") || "—"}
              </div>
              <div className="mt-0.5 text-xs text-muted">{r.reason}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
