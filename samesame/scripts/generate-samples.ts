/** Writes the demo files in public/samples. Deterministic: same seed, same files. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import writeXlsx from "write-excel-file/node";
import { invoicesAndPayments, ordersAndPayouts, registrationsAndPayments, rng, tableToCsv, twoVersions } from "../src/lib/fixtures/generate";
import type { Cell, Table } from "../src/lib/engine/types";

const dir = join(import.meta.dirname, "..", "public", "samples");
mkdirSync(dir, { recursive: true });
const csv = (file: string, t: Table) => writeFileSync(join(dir, file), tableToCsv(t));

async function xlsx(file: string, t: Table) {
  // Write real numbers and dates so the sample exercises typed Excel cells.
  const rows = t.rows.map((r) =>
    r.map((c) => {
      if (typeof c !== "string") return c;
      const amount = /^[\d,]+\.\d\d$/.test(c) ? Number(c.replace(/,/g, "")) : null;
      if (amount !== null) return { value: amount, format: "#,##0.00" };
      const m = c.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (m) return { value: new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])), format: "dd/mm/yyyy" };
      return c;
    }),
  );
  const data = [t.columns.map((c) => ({ value: c, fontWeight: "bold" })), ...rows];
  const buf = await (writeXlsx as unknown as (d: unknown, o: unknown) => { toBuffer(): Promise<Buffer> })(data, {
    sheet: "Invoices",
    columns: t.columns.map(() => ({ width: 22 })),
  }).toBuffer();
  writeFileSync(join(dir, file), buf);
}

const inv = invoicesAndPayments(80, 101);
await xlsx("invoices.xlsx", inv.a);
csv("invoices.csv", inv.a);
csv("payments.csv", inv.b);

const ord = ordersAndPayouts(80, 102);
csv("orders.csv", ord.a);
csv("settlement.csv", ord.b);

const reg = registrationsAndPayments(80, 103);
csv("registrations.csv", reg.a);
csv("event-payments.csv", reg.b);

const ver = twoVersions(60, 104);
csv("staff-march.csv", ver.a);
csv("staff-april.csv", ver.b);

// Contact lists keyed by email, with case and whitespace differences.
const r = rng(105);
const people = registrationsAndPayments(90, 106).a.rows;
const crm: Cell[][] = [], news: Cell[][] = [];
const cities = ["Chennai", "Bengaluru", "Mumbai", "Pune", "Delhi", "Hyderabad", "London", "Austin"];
people.forEach(([name, email]) => {
  const inCrm = r.chance(0.85), inNews = r.chance(0.75);
  if (inCrm) crm.push([name, email, r.pick(cities)]);
  if (inNews || !inCrm) news.push([r.chance(0.4) ? String(email).toUpperCase() : ` ${email}`, name, `2026-0${r.int(1, 9)}-1${r.int(0, 9)}`]);
});
csv("crm-contacts.csv", { name: "crm", columns: ["Name", "Email", "City"], rows: crm });
csv("newsletter-list.csv", { name: "news", columns: ["Email Address", "Full Name", "Subscribed On"], rows: news });
console.log("Samples written to", dir);
