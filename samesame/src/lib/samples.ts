import type { PresetId } from "./engine/types";

export interface SampleSet {
  a: { file: string; label: string };
  b: { file: string; label: string };
  story: string;
}

/** Sample files shipped in public/samples (regenerate with `npm run samples`). */
export const SAMPLES: Record<PresetId, SampleSet> = {
  "payments-invoices": {
    a: { file: "invoices.xlsx", label: "Invoices" },
    b: { file: "payments.csv", label: "Payments" },
    story: "80 invoices and the payments received against them: some payments cover several invoices, some invoices were paid in two parts, and a few are unpaid.",
  },
  "bank-reconciliation": {
    a: { file: "bank-book.csv", label: "Bank book" },
    b: { file: "bank-statement.xls", label: "Bank statement" },
    story:
      "Three months of a bank book from the accounts software and the bank's statement download (an .xls that is really an HTML table, as many banks send). Cheques cleared days later, several cheques were deposited on one slip, a refund went out for the same amount as a receipt, and the bank's charges are not in the books yet.",
  },
  "payouts-orders": {
    a: { file: "orders.csv", label: "Orders" },
    b: { file: "settlement.csv", label: "Settlement" },
    story: "80 online orders and the payment gateway's settlement report, net of a 2% fee plus GST. A few settlement lines have no order reference.",
  },
  "missing-rows": {
    a: { file: "crm-contacts.csv", label: "CRM contacts" },
    b: { file: "newsletter-list.csv", label: "Newsletter list" },
    story: "Two contact lists with emails written in different cases. Who is in one list but not the other?",
  },
  names: {
    a: { file: "registrations.csv", label: "Registrations" },
    b: { file: "event-payments.csv", label: "Payments" },
    story: "Event registrations and the payments received, with typos, swapped first and last names and missing emails.",
  },
  versions: {
    a: { file: "staff-march.csv", label: "March" },
    b: { file: "staff-april.csv", label: "April" },
    story: "Two monthly versions of a staff sheet: some people left, some joined, and some salaries and statuses changed.",
  },
};
