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

// ------------------------------------------------------------------ invoices and a bank statement

const IFSC = ["HDFC", "ICIC", "SBIN", "UTIB", "KKBK", "YESB", "PUNB", "BARB"];

/** How an invoice number shows up when a customer types it into a payment. */
function refInNarration(r: Rng, no: number): string {
  return r.pick([`INV${no}`, `INV ${no}`, `INV-${no}`, `INV/${no}`, `${no}`]);
}

/** A bank narration for money received, in the styles Indian banks use. */
function creditNarration(r: Rng, payer: string, refs: string[]): string {
  const name = payer.toUpperCase().replace(/[^A-Z0-9 &]/g, "").slice(0, 28);
  const ref = refs.length ? refs.join(" ") : "";
  const utr = `${r.int(100000, 999999)}${r.int(100000, 999999)}`;
  switch (r.int(0, 3)) {
    case 0:
      return `NEFT CR-${r.pick(IFSC)}0${r.int(100000, 999999)}-${name}${ref ? "-" + ref : ""}-N${r.int(10, 99)}${r.int(10000000, 99999999)}`;
    case 1:
      return `UPI/${utr}/${name}/${r.pick(["okaxis", "oksbi", "ybl", "paytm"])}${ref ? "/" + ref : ""}`;
    case 2:
      return `IMPS-${utr}-${name}-${r.pick(IFSC)}-XXXXXXXX${r.int(1000, 9999)}${ref ? "-" + ref : ""}`;
    default:
      return `RTGS CR-${r.pick(IFSC)}R5${r.int(10000000, 99999999)}${r.int(1000, 9999)}-${name}${ref ? " " + ref : ""}`;
  }
}

function debitNarration(r: Rng): string {
  return r.pick([
    () => `ATW-${r.int(400000, 499999)}XXXXXX${r.int(1000, 9999)}-S1ANMU${r.int(10, 99)}-MUMBAI`,
    () => `NEFT DR-${r.pick(IFSC)}0${r.int(100000, 999999)}-${r.pick(["SALARY", "RENT", "VENDOR"])} ${r.pick(LAST).toUpperCase()}`,
    () => `POS ${r.int(400000, 499999)}XXXXXX${r.int(1000, 9999)} ${r.pick(["AMAZON", "SWIGGY", "DMART", "IRCTC"])}`,
    () => `CHQ PAID-MICR INWARD CLEARING-${String(r.int(1, 999999)).padStart(6, "0")}`,
    () => `GST PAYMENT CHALLAN ${r.int(10000000, 99999999)}`,
  ])();
}

/**
 * Invoices against a raw bank statement (HDFC-style columns), the hardest common case:
 * references only inside narrations and only sometimes, payer names inside narrations,
 * UTRs, IFSC codes and masked account numbers as noise, withdrawals mixed in, round amounts.
 */
export function invoicesAndBankStatement(n: number, seed = 5, typoRate = 0.1): Fixture {
  const r = rng(seed);
  const inv: Cell[][] = [];
  const lines: { day: number; narration: string; ref: string; out: number; in: number }[] = [];
  const truth: TruthLink[] = [];
  const customers = Array.from({ length: Math.max(8, Math.floor(n / 4)) }, () => companyName(r));
  let invNo = 2001;
  const newInvoice = (customer: string, day: number) => {
    const cents = amountCents(r);
    inv.push([`INV-${invNo}`, customer, fmtDMY(day), fmtINR(cents)]);
    return { row: inv.length - 1, no: invNo++, cents };
  };
  const credit = (customer: string, day: number, cents: number, refs: string[]) => {
    lines.push({ day, narration: creditNarration(r, noisyName(r, customer, typoRate), refs), ref: `${r.int(100000000, 999999999)}`, out: 0, in: cents });
    return lines.length - 1;
  };
  while (inv.length < n) {
    const customer = r.pick(customers);
    const day = BASE_DAY + r.int(0, 90);
    const roll = r.next();
    if (roll < 0.65) {
      const x = newInvoice(customer, day);
      const b = credit(customer, day + r.int(0, 20), x.cents, r.chance(0.6) ? [refInNarration(r, x.no)] : []);
      truth.push({ aRows: [x.row], bRows: [b] });
    } else if (roll < 0.75) {
      const k = r.int(2, 3);
      const xs = Array.from({ length: k }, (_, i) => newInvoice(customer, day + i));
      const b = credit(customer, day + r.int(5, 20), xs.reduce((s, x) => s + x.cents, 0), r.chance(0.5) ? xs.map((x) => `INV${x.no}`) : []);
      truth.push({ aRows: xs.map((x) => x.row), bRows: [b] });
    } else if (roll < 0.82) {
      const x = newInvoice(customer, day);
      const first = Math.round(x.cents * r.pick([0.4, 0.5, 0.6]));
      const b1 = credit(customer, day + r.int(0, 10), first, r.chance(0.6) ? [refInNarration(r, x.no)] : []);
      const b2 = credit(customer, day + r.int(11, 30), x.cents - first, r.chance(0.6) ? [refInNarration(r, x.no)] : []);
      truth.push({ aRows: [x.row], bRows: [b1, b2].sort((p, q) => p - q) });
    } else {
      newInvoice(customer, day); // unpaid
    }
  }
  // Withdrawals and unrelated credits (interest, refunds from suppliers).
  for (let i = 0, extra = Math.floor(n * 0.35); i < extra; i++) {
    lines.push({ day: BASE_DAY + r.int(0, 110), narration: debitNarration(r), ref: `${r.int(100000, 999999)}`, out: amountCents(r), in: 0 });
  }
  for (let i = 0, extra = Math.max(1, Math.floor(n * 0.03)); i < extra; i++) {
    lines.push({ day: BASE_DAY + r.int(0, 110), narration: r.pick(["INT CREDIT", `REFUND ${r.pick(CO_A).toUpperCase()} TRADERS`]), ref: "", out: 0, in: amountCents(r) });
  }
  // A statement is in date order.
  const order = lines.map((_, i) => i).sort((x, y) => lines[x].day - lines[y].day || x - y);
  const newIndex = new Array<number>(order.length);
  order.forEach((old, pos) => (newIndex[old] = pos));
  for (const t of truth) t.bRows = t.bRows.map((x) => newIndex[x]).sort((x, y) => x - y);
  let balance = 50_000_000;
  const rows: Cell[][] = order.map((i) => {
    const l = lines[i];
    balance += l.in - l.out;
    const d = new Date(l.day * 86_400_000);
    const short = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCFullYear()).slice(2)}`;
    return [short, l.narration, l.ref, short, l.out ? fmtINR(l.out) : "", l.in ? fmtINR(l.in) : "", fmtINR(balance)];
  });
  return {
    a: { name: "invoices.csv", columns: ["Invoice No", "Customer", "Invoice Date", "Amount"], rows: inv },
    b: { name: "statement.csv", columns: ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"], rows },
    truth,
  };
}

// ------------------------------------------------------------------ books and bank (bank reconciliation)

function fmtTally(day: number): string {
  const d = iso(day);
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/**
 * A Tally-style bank book (Debit = money into the bank) against the bank's statement
 * (Credit = money in). Covers receipts, NEFT and cheque payments that clear days later,
 * unpresented cheques, deposits not yet credited, batch cheque deposits, bank charges and
 * interest, recurring rent of the same amount, and refunds of the same amount in the other
 * direction (which must not be paired with the original receipt).
 */
export function booksAndBank(n: number, seed = 6, typoRate = 0.1): Fixture {
  const r = rng(seed);
  const books: Cell[][] = [];
  const lines: { day: number; desc: string; ref: string; dr: number; cr: number }[] = [];
  const truth: TruthLink[] = [];
  const customers = Array.from({ length: Math.max(8, Math.floor(n / 5)) }, () => companyName(r));
  const vendors = Array.from({ length: Math.max(6, Math.floor(n / 8)) }, () => (r.chance(0.5) ? companyName(r) : personName(r)));
  let vch = 1;
  let chq = r.int(100, 900);
  const book = (day: number, party: string, type: "Receipt" | "Payment", cents: number, cheque = "") => {
    books.push([fmtTally(day), party, type, String(vch++), cheque, type === "Receipt" ? fmtINR(cents) : "", type === "Payment" ? fmtINR(cents) : ""]);
    return books.length - 1;
  };
  const bank = (day: number, desc: string, ref: string, dr: number, cr: number) => {
    lines.push({ day, desc, ref, dr, cr });
    return lines.length - 1;
  };
  const landlord = personName(r);
  const rent = r.int(15, 60) * 1000_00;
  for (let m = 0; m < 3 && books.length < n; m++) {
    const day = BASE_DAY + m * 30 + r.int(0, 4);
    const a = book(day, `${landlord} (rent)`, "Payment", rent);
    const b = bank(day + r.int(0, 2), `NEFT DR-${r.pick(IFSC)}0${r.int(100000, 999999)}-${landlord.toUpperCase()}-RENT`, `N${r.int(100000000, 999999999)}`, rent, 0);
    truth.push({ aRows: [a], bRows: [b] });
  }
  while (books.length < n) {
    const day = BASE_DAY + r.int(0, 85);
    const roll = r.next();
    if (roll < 0.42) {
      const c = r.pick(customers), cents = amountCents(r);
      const a = book(day, c, "Receipt", cents);
      const b = bank(day + r.int(0, 2), creditNarration(r, noisyName(r, c, typoRate), []), `${r.int(100000000, 999999999)}`, 0, cents);
      truth.push({ aRows: [a], bRows: [b] });
    } else if (roll < 0.62) {
      const v = r.pick(vendors), cents = amountCents(r);
      const a = book(day, v, "Payment", cents);
      const b = bank(day + r.int(0, 2), `NEFT DR-${r.pick(IFSC)}0${r.int(100000, 999999)}-${noisyName(r, v, typoRate).toUpperCase()}`, `N${r.int(100000000, 999999999)}`, cents, 0);
      truth.push({ aRows: [a], bRows: [b] });
    } else if (roll < 0.74) {
      // Cheque payment: cleared 2-10 days later, quoting the cheque number.
      const v = r.pick(vendors), cents = amountCents(r), no = String(chq++).padStart(6, "0");
      const a = book(day, v, "Payment", cents, no);
      const b = bank(day + r.int(2, 10), `CHQ PAID-MICR INWARD CLEARING-${no}-${noisyName(r, v, typoRate).toUpperCase()}`, no, cents, 0);
      truth.push({ aRows: [a], bRows: [b] });
    } else if (roll < 0.8) {
      book(day, r.pick(vendors), "Payment", amountCents(r), String(chq++).padStart(6, "0")); // not presented yet
    } else if (roll < 0.84) {
      book(day, r.pick(customers), "Receipt", amountCents(r)); // deposited, not yet credited
    } else if (roll < 0.92) {
      // Batch deposit: 2-4 customer cheques recorded separately, credited as one line.
      const k = r.int(2, 4);
      const rows = Array.from({ length: k }, () => book(day, r.pick(customers), "Receipt", r.int(5_000_00, 2_00_000_00)));
      const total = rows.reduce((s, i) => s + Math.round(Number(String(books[i][5]).replace(/,/g, "")) * 100), 0);
      const b = bank(day + r.int(1, 3), `CLG CHQ DEPOSIT-SLIP ${r.int(1000, 9999)}-${k} CHQS`, "", 0, total);
      truth.push({ aRows: rows, bRows: [b] });
    } else {
      // Receipt and a refund of the same amount to the same party a few days later.
      const c = r.pick(customers), cents = amountCents(r);
      const a1 = book(day, c, "Receipt", cents);
      const a2 = book(day + r.int(1, 4), c, "Payment", cents);
      const b1 = bank(day + r.int(0, 1), creditNarration(r, noisyName(r, c, typoRate), []), `${r.int(100000000, 999999999)}`, 0, cents);
      const b2 = bank(day + r.int(4, 6), `NEFT DR-${r.pick(IFSC)}0${r.int(100000, 999999)}-${c.toUpperCase()}-REFUND`, `N${r.int(100000000, 999999999)}`, cents, 0);
      truth.push({ aRows: [a1], bRows: [b1] }, { aRows: [a2], bRows: [b2] });
    }
  }
  // Bank-only lines: charges and interest the books have not recorded yet.
  for (let i = 0, extra = Math.max(2, Math.floor(n * 0.05)); i < extra; i++) {
    if (r.chance(0.6)) bank(BASE_DAY + r.int(0, 90), r.pick(["CHRG: SMS ALERT", "GST ON CHARGES", "CHRG: NEFT", "ECS DR-INSURANCE"]), "", r.int(10_00, 2_000_00), 0);
    else bank(BASE_DAY + r.int(0, 90), "INT.PD:SB INTEREST", "", 0, r.int(100_00, 5_000_00));
  }
  const order = lines.map((_, i) => i).sort((x, y) => lines[x].day - lines[y].day || x - y);
  const newIndex = new Array<number>(order.length);
  order.forEach((old, pos) => (newIndex[old] = pos));
  for (const t of truth) t.bRows = t.bRows.map((x) => newIndex[x]).sort((x, y) => x - y);
  let balance = 1_00_00_000_00;
  const rows: Cell[][] = order.map((i) => {
    const l = lines[i];
    balance += l.cr - l.dr;
    return [fmtDMY(l.day), fmtDMY(l.day), l.desc, l.ref, l.dr ? fmtPlain(l.dr) : "", l.cr ? fmtPlain(l.cr) : "", fmtPlain(balance)];
  });
  return {
    a: { name: "bank-book.csv", columns: ["Date", "Particulars", "Vch Type", "Vch No.", "Chq No.", "Debit", "Credit"], rows: books },
    b: { name: "bank-statement.csv", columns: ["Txn Date", "Value Date", "Description", "Ref No./Cheque No.", "Debit", "Credit", "Balance"], rows },
    truth,
  };
}

// ------------------------------------------------------------------ orders and settlement lines (marketplace)

/**
 * A marketplace settlement report with several lines per order (Amazon-style amount-type /
 * amount-description / amount): the price, a 12% commission and 18% tax on that commission,
 * sometimes a shipping charge and its chargeback. 8% of orders are not settled yet and a few
 * lines belong to orders from another channel.
 */
export function ordersAndSettlementLines(n: number, seed = 7): Fixture {
  const r = rng(seed);
  const orders: Cell[][] = [];
  const lines: { day: number; order: string; type: string; desc: string; cents: number; link: number }[] = [];
  const truth: TruthLink[] = [];
  const id = () => `${r.int(402, 408)}-${r.int(1000000, 9999999)}-${r.int(1000000, 9999999)}`;
  const settle = (order: string, day: number, price: number, link: number) => {
    const commission = Math.round(price * 0.12);
    const tax = Math.round(commission * 0.18);
    lines.push({ day, order, type: "ItemPrice", desc: "Principal", cents: price, link });
    lines.push({ day, order, type: "ItemFees", desc: "Commission", cents: -commission, link });
    lines.push({ day, order, type: "ItemFees", desc: "Tax on commission", cents: -tax, link });
    if (r.chance(0.15)) {
      const ship = r.int(40_00, 120_00);
      lines.push({ day, order, type: "ItemPrice", desc: "Shipping", cents: ship, link });
      lines.push({ day, order, type: "ItemFees", desc: "ShippingChargeback", cents: -ship, link });
    }
  };
  for (let i = 0; i < n; i++) {
    const order = id(), day = BASE_DAY + r.int(0, 60), price = r.int(199_00, 25_000_00);
    orders.push([order, fmtISO(day), fmtPlain(price)]);
    if (r.chance(0.92)) settle(order, day + r.int(7, 14), price, i);
  }
  for (let i = 0, extra = Math.max(1, Math.floor(n * 0.02)); i < extra; i++) settle(id(), BASE_DAY + r.int(7, 74), r.int(199_00, 25_000_00), -1);
  const order = lines.map((_, i) => i).sort((x, y) => lines[x].day - lines[y].day || x - y);
  const byLink = new Map<number, number[]>();
  order.forEach((old, pos) => {
    const l = lines[old].link;
    if (l < 0) return;
    const list = byLink.get(l);
    if (list) list.push(pos);
    else byLink.set(l, [pos]);
  });
  for (const [a, bRows] of byLink) truth.push({ aRows: [a], bRows });
  truth.sort((x, y) => x.aRows[0] - y.aRows[0]);
  return {
    a: { name: "orders.csv", columns: ["Order ID", "Order Date", "Order Amount"], rows: orders },
    b: {
      name: "settlement.csv",
      columns: ["settlement-id", "order-id", "posted-date", "amount-type", "amount-description", "amount"],
      rows: order.map((i) => {
        const l = lines[i];
        return ["14529786021", l.order, fmtISO(l.day), l.type, l.desc, fmtPlain(l.cents)];
      }),
    },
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
