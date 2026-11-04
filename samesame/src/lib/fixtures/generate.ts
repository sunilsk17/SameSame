/**
 * Seeded generators for realistic, messy reconciliation data with known answers.
 * Used by the accuracy benchmark, unit tests and the downloadable sample files.
 */
import type { Cell, Table } from "../engine/types";

export interface TruthLink {
  aRows: number[];
  bRows: number[];
}

export interface Fixture {
  a: Table;
  b: Table;
  truth: TruthLink[];
}

/** Small, fast, deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let t = seed >>> 0;
  const next = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rng>;

const FIRST = [
  "Aarav", "Priya", "Rahul", "Ananya", "Vikram", "Sneha", "Arjun", "Kavya", "Rohan", "Meera", "Karthik", "Divya",
  "Sanjay", "Lakshmi", "Nikhil", "Pooja", "Suresh", "Deepa", "Amit", "Neha", "James", "Emma", "Oliver", "Sophia",
  "Liam", "Ava", "Noah", "Mia", "Lucas", "Isla", "Ethan", "Grace", "Daniel", "Chloe", "Samuel", "Zara",
];
const LAST = [
  "Sharma", "Iyer", "Reddy", "Nair", "Gupta", "Menon", "Patel", "Krishnan", "Rao", "Kumar", "Singh", "Joshi",
  "Pillai", "Mehta", "Bose", "Das", "Smith", "Brown", "Wilson", "Taylor", "Clarke", "Walker", "Hughes", "Evans",
  "Fernandes", "D'Souza", "Banerjee", "Chatterjee", "Kapoor", "Malhotra",
];
const CO_A = ["Sri", "Bright", "Blue", "Green", "Golden", "Prime", "Apex", "Sunrise", "Lotus", "Metro", "Royal", "Silver", "Nova", "Delta", "Orbit", "Pioneer"];
const CO_B = ["Traders", "Textiles", "Foods", "Logistics", "Pharma", "Engineering", "Electricals", "Agencies", "Furniture", "Exports", "Motors", "Studios", "Solutions", "Hardware"];
const CO_MID = ["", "Krishna", "Ganesh", "Balaji", "Shiv", "United", "National", "Global", "Star", "Raj", "Venkatesh", "Om"];
const CO_SUFFIX = ["Pvt Ltd", "Private Limited", "LLP", "& Co", "Ltd", "", "Enterprises"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const BASE_DAY = Date.UTC(2026, 3, 1) / 86_400_000; // 1 Apr 2026

function iso(day: number): Date {
  return new Date(day * 86_400_000);
}
function fmtDMY(day: number): string {
  const d = iso(day);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}
function fmtDMonY(day: number): string {
  const d = iso(day);
  return `${String(d.getUTCDate()).padStart(2, "0")}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}
function fmtISO(day: number): string {
  return iso(day).toISOString().slice(0, 10);
}
/** Indian digit grouping: 1,23,456.78 */
export function fmtINR(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const units = String(Math.floor(abs / 100));
  const frac = String(abs % 100).padStart(2, "0");
  let head = units.length > 3 ? units.slice(0, -3) : "";
  const tail = units.length > 3 ? units.slice(-3) : units;
  head = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${head ? head + "," : ""}${tail}.${frac}`;
}
function fmtPlain(cents: number): string {
  return (cents / 100).toFixed(2);
}

function personName(r: Rng) {
  return `${r.pick(FIRST)} ${r.pick(LAST)}`;
}
function companyName(r: Rng) {
  const suffix = r.pick(CO_SUFFIX);
  const mid = r.pick(CO_MID);
  return `${r.pick(CO_A)}${mid ? " " + mid : ""} ${r.pick(CO_B)}${suffix ? " " + suffix : ""}`;
}

/** Realistic variations of how the same name shows up in another system. */
function noisyName(r: Rng, name: string, typoRate: number): string {
  let s = name;
  if (r.chance(0.3)) s = s.toUpperCase();
  if (r.chance(0.25)) s = s.replace(/ (Pvt Ltd|Private Limited|LLP|Ltd|& Co|Enterprises)$/, "");
  if (r.chance(0.1)) s = s.replace("Private Limited", "Pvt. Ltd.");
  if (r.chance(0.08) && s.split(" ").length === 2) s = s.split(" ").reverse().join(" ");
  if (r.chance(typoRate)) {
    const letters = [...s];
    const i = r.int(1, Math.max(1, letters.length - 2));
    if (/[a-z]/i.test(letters[i])) {
      const op = r.int(0, 2);
      if (op === 0) letters.splice(i, 1);
      else if (op === 1) letters.splice(i, 0, letters[i]);
      else [letters[i], letters[i + 1]] = [letters[i + 1] ?? letters[i], letters[i]];
    }
    s = letters.join("");
  }
  return s;
}

function amountCents(r: Rng): number {
  if (r.chance(0.2)) return r.int(5, 250) * 100_00; // round thousands
  return r.int(50_000, 25_000_000);
}

// ------------------------------------------------------------------ invoices and payments

export function invoicesAndPayments(n: number, seed = 1, typoRate = 0.15): Fixture {
  const r = rng(seed);
  const invRows: Cell[][] = [];
  const payRows: Cell[][] = [];
  const truth: TruthLink[] = [];
  const customers = Array.from({ length: Math.max(8, Math.floor(n / 4)) }, () => companyName(r));
  let invNo = 1001;
  const newInvoice = (customer: string, day: number) => {
    const cents = amountCents(r);
    invRows.push([`INV-${invNo}`, customer, fmtDMY(day), fmtINR(cents)]);
    return { row: invRows.length - 1, no: invNo++, cents, day, customer };
  };
  const ref = (no: number) => r.pick([`INV-${no}`, `Inv ${no}`, `${no}`, `NEFT/INV${no}`, `UTR${r.int(100000000, 999999999)}`, ""]);
  const pay = (customer: string, day: number, cents: number, reference: string) => {
    payRows.push([fmtDMonY(day), noisyName(r, customer, typoRate), fmtPlain(cents), reference]);
    return payRows.length - 1;
  };

  while (invRows.length < n) {
    const customer = r.pick(customers);
    const day = BASE_DAY + r.int(0, 90);
    const roll = r.next();
    if (roll < 0.68) {
      const inv = newInvoice(customer, day);
      const b = pay(customer, day + r.int(0, 30), inv.cents, ref(inv.no));
      truth.push({ aRows: [inv.row], bRows: [b] });
    } else if (roll < 0.78) {
      // one payment settles 2-3 invoices of the same customer
      const k = r.int(2, 3);
      const invs = Array.from({ length: k }, (_, i) => newInvoice(customer, day + i * r.int(1, 4)));
      const total = invs.reduce((s, x) => s + x.cents, 0);
      const b = pay(customer, day + r.int(5, 25), total, r.pick(["", `Bills ${invs.map((x) => x.no).join(",")}`, `UTR${r.int(100000000, 999999999)}`]));
      truth.push({ aRows: invs.map((x) => x.row), bRows: [b] });
    } else if (roll < 0.85) {
      // one invoice paid in two instalments
      const inv = newInvoice(customer, day);
      const first = Math.round(inv.cents * r.pick([0.3, 0.4, 0.5, 0.6]));
      const b1 = pay(customer, day + r.int(0, 10), first, ref(inv.no));
      const b2 = pay(customer, day + r.int(11, 30), inv.cents - first, ref(inv.no));
      truth.push({ aRows: [inv.row], bRows: [b1, b2].sort((x, y) => x - y) });
    } else if (roll < 0.93) {
      newInvoice(customer, day); // unpaid
    } else {
      // paid with a rounding difference under one rupee
      const inv = newInvoice(customer, day);
      const b = pay(customer, day + r.int(0, 30), inv.cents - r.int(1, 99), ref(inv.no));
      truth.push({ aRows: [inv.row], bRows: [b] });
    }
  }
  // payments with no invoice at all
  const extra = Math.max(1, Math.floor(n * 0.04));
  for (let i = 0; i < extra; i++) pay(companyName(r), BASE_DAY + r.int(0, 120), amountCents(r), `UTR${r.int(100000000, 999999999)}`);

  // shuffle payments so file order carries no signal
  const order = payRows.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const newIndex = new Array<number>(order.length);
  order.forEach((old, pos) => (newIndex[old] = pos));
  const shuffled = order.map((old) => payRows[old]);
  for (const t of truth) t.bRows = t.bRows.map((x) => newIndex[x]).sort((x, y) => x - y);

  return {
    a: { name: "invoices.csv", columns: ["Invoice No", "Customer", "Invoice Date", "Amount"], rows: invRows },
    b: { name: "payments.csv", columns: ["Paid On", "Payer", "Amount Received", "Reference"], rows: shuffled },
    truth,
  };
}

// ------------------------------------------------------------------ orders and payouts

export function ordersAndPayouts(n: number, seed = 2): Fixture {
  const r = rng(seed);
  const orders: Cell[][] = [];
  const payouts: Cell[][] = [];
  const truth: TruthLink[] = [];
  for (let i = 0; i < n; i++) {
    const id = `ORD-${String(50000 + i)}`;
    const day = BASE_DAY + r.int(0, 60);
    const cents = r.int(19_900, 1_500_000);
    orders.push([id, fmtISO(day), fmtPlain(cents), r.pick(["UPI", "Card", "Netbanking", "Wallet"])]);
    const roll = r.next();
    if (roll < 0.9) {
      const fee = Math.round(cents * 0.02);
      const gst = Math.round(fee * 0.18);
      payouts.push([r.chance(0.7) ? id : id.replace("ORD-", ""), fmtDMY(day + r.int(1, 3)), fmtPlain(cents - fee - gst), fmtPlain(fee + gst)]);
      truth.push({ aRows: [i], bRows: [payouts.length - 1] });
    } else if (roll < 0.95) {
      // settled without an order reference: must be matched on amount and date
      const fee = Math.round(cents * 0.02);
      const gst = Math.round(fee * 0.18);
      payouts.push(["", fmtDMY(day + r.int(1, 3)), fmtPlain(cents - fee - gst), fmtPlain(fee + gst)]);
      truth.push({ aRows: [i], bRows: [payouts.length - 1] });
    }
    // else: not settled yet
  }
  return {
    a: { name: "orders.csv", columns: ["Order ID", "Order Date", "Order Amount", "Method"], rows: orders },
    b: { name: "settlement.csv", columns: ["Order Ref", "Settled On", "Net Amount", "Fees"], rows: payouts },
    truth,
  };
}

// ------------------------------------------------------------------ people lists

export function registrationsAndPayments(n: number, seed = 3, typoRate = 0.2): Fixture {
  const r = rng(seed);
  const regs: Cell[][] = [];
  const pays: Cell[][] = [];
  const truth: TruthLink[] = [];
  const seen = new Set<string>();
  let attempts = 0;
  while (regs.length < n) {
    // Plain names first; add a middle initial once the plain combinations run out.
    const name = attempts++ < n * 3 ? personName(r) : `${r.pick(FIRST)} ${String.fromCharCode(65 + r.int(0, 25))}. ${r.pick(LAST)}`;
    if (seen.has(name)) continue;
    seen.add(name);
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}${r.int(1, 99)}@example.com`;
    const phone = `9${r.int(100000000, 999999999)}`;
    regs.push([name, email, phone]);
    if (r.chance(0.8)) {
      const payer = noisyName(r, name, typoRate);
      pays.push([payer, r.chance(0.5) ? email : "", fmtPlain(150000), fmtDMY(BASE_DAY + r.int(0, 20))]);
      truth.push({ aRows: [regs.length - 1], bRows: [pays.length - 1] });
    }
  }
  return {
    a: { name: "registrations.csv", columns: ["Name", "Email", "Phone"], rows: regs },
    b: { name: "payments.csv", columns: ["Payer Name", "Payer Email", "Amount", "Date"], rows: pays },
    truth,
  };
}

// ------------------------------------------------------------------ two versions

export function twoVersions(n: number, seed = 4): Fixture & { changed: number[] } {
  const r = rng(seed);
  const old: Cell[][] = [];
  const next: Cell[][] = [];
  const truth: TruthLink[] = [];
  const changed: number[] = [];
  for (let i = 0; i < n; i++) {
    const row: Cell[] = [`EMP${String(1000 + i).padStart(5, "0")}`, personName(r), r.pick(["Sales", "Ops", "Finance", "Tech"]), fmtPlain(r.int(2_500_000, 15_000_000)), "Active"];
    old.push(row);
    const roll = r.next();
    if (roll < 0.03) continue; // removed in the new version
    const copy = row.slice();
    if (roll < 0.15) {
      if (r.chance(0.5)) copy[3] = fmtPlain(Math.round(Number(row[3]) * 100 * 1.08));
      else copy[4] = "Inactive";
      changed.push(i);
    }
    next.push(copy);
    truth.push({ aRows: [i], bRows: [next.length - 1] });
  }
  const added = Math.max(1, Math.floor(n * 0.04));
  for (let j = 0; j < added; j++) next.push([`EMP9${String(j).padStart(6, "0")}`, personName(r), "Tech", fmtPlain(r.int(2_500_000, 15_000_000)), "Active"]);
  const cols = ["Employee ID", "Name", "Department", "Salary", "Status"];
  return { a: { name: "march.csv", columns: cols, rows: old }, b: { name: "april.csv", columns: cols, rows: next }, truth, changed };
}

export function tableToCsv(t: Table): string {
  const esc = (v: Cell) => {
    const s = v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [t.columns.map(esc).join(","), ...t.rows.map((row) => row.map(esc).join(","))].join("\n") + "\n";
}
