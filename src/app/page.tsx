import Link from "next/link";
import { LandingDemo } from "@/components/LandingDemo";
import { SITE } from "@/lib/site";
import { TASKS } from "@/lib/tasks";

const COMPARE: { feature: string; vlookup: string; pq: string; ai: string; us: string }[] = [
  { feature: "One payment that covers several invoices", vlookup: "No", pq: "No", ai: "Sometimes", us: "Yes" },
  { feature: "Amount and date tolerances, misspelled names", vlookup: "No", pq: "Names only", ai: "Yes", us: "Yes" },
  { feature: "Same answer every time, with a reason per row", vlookup: "Yes", pq: "Yes", ai: "Varies by run", us: "Yes" },
  { feature: "Data stays on your computer", vlookup: "Yes", pq: "Yes", ai: "Sent to a cloud model", us: "Yes" },
  { feature: "No formulas, no special licence", vlookup: "Formulas", pq: "Setup per file", ai: "Paid add-on", us: "Yes" },
];

const FAQ = [
  { q: "Is it really private?", a: "Yes. The files are read and matched by code running in your browser tab. There is no server that receives them, and the page works with your internet switched off once it has loaded. The privacy page shows how to check this yourself." },
  { q: "Which files can I use?", a: "CSV and TSV, Excel .xlsx and old .xls, and OpenDocument .ods, as exported by accounting software, banks, payment gateways, marketplaces or any spreadsheet. Bank downloads that are really web pages or text with an .xls name work too, and header rows lower down the sheet are found automatically. PDF statements are not supported; download Excel or CSV instead." },
  { q: "How big can the files be?", a: "Tens of thousands of rows per file reconcile in seconds on a typical laptop. Very large files are limited by your browser's memory." },
  { q: "How does it decide what matches?", a: "It compares the column pairs you choose: IDs after removing formatting, amounts within your tolerance, dates within a window and names with typo-tolerant similarity. Then it pairs rows one-to-one to maximise the total score, looks for rows that add up, and sends uncertain pairs to review. Every result says why." },
  { q: "What does it cost?", a: "Nothing. SameSame is free and open source under the MIT licence. Everything runs in your browser, so there is no server to pay for." },
  { q: "Does it work offline?", a: "Yes. After your first visit the site is stored by your browser, so it opens and reconciles files with no internet connection. You can also install it as an app from the browser menu." },
];

export default function Home() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-12 pt-10 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div>
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-b-matched" aria-hidden="true" /> Free · runs in your browser · nothing uploaded
          </p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Two spreadsheets in.
            <br />
            Every match, gap and mismatch out.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted">
            {SITE.name} reconciles payments with invoices, payouts with orders and messy lists of names, including the hard cases VLOOKUP can&apos;t do: one payment for three invoices, fees, typos and missing references.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/app/" className="rounded-lg bg-accent px-5 py-3 font-medium text-accent-fg hover:opacity-90">
              Reconcile two files
            </Link>
            <Link href="/app/?preset=payments-invoices&sample=1" className="rounded-lg border border-line bg-surface px-5 py-3 font-medium hover:bg-surface-2">
              Try it with sample data
            </Link>
          </div>
        </div>
        <LandingDemo />
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:grid-cols-3">
          {[
            ["1. Drop in two files", "Excel or CSV exports from your bank, accounting software, gateway or any sheet."],
            ["2. Check the column pairs", "SameSame suggests which columns to compare and how strictly. Change anything."],
            ["3. Review and export", "Matched, different, grouped, needs review, missing on each side: one Excel workbook."],
          ].map(([t, d]) => (
            <div key={t}>
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="use-cases" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
        <h2 className="text-2xl font-semibold tracking-tight">What people use it for</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TASKS.map((t) => (
            <Link key={t.slug} href={`/${t.slug}/`} className="rounded-xl border border-line bg-surface p-4 transition hover:border-accent">
              <div className="font-medium">{t.nav}</div>
              <p className="mt-1 line-clamp-3 text-sm text-muted">{t.intro}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-14">
        <h2 className="text-2xl font-semibold tracking-tight">Why not VLOOKUP, Power Query or an AI chat?</h2>
        <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-3 font-medium"> </th>
                <th className="px-4 py-3 font-medium">VLOOKUP</th>
                <th className="px-4 py-3 font-medium">Power Query</th>
                <th className="px-4 py-3 font-medium">AI chat in Excel</th>
                <th className="px-4 py-3 font-medium text-accent">{SITE.name}</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.feature} className="border-t border-line">
                  <td className="px-4 py-3 font-medium">{r.feature}</td>
                  <td className="px-4 py-3 text-muted">{r.vlookup}</td>
                  <td className="px-4 py-3 text-muted">{r.pq}</td>
                  <td className="px-4 py-3 text-muted">{r.ai}</td>
                  <td className="px-4 py-3 font-medium text-b-matched">{r.us}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 pb-20">
        <h2 className="text-2xl font-semibold tracking-tight">Questions</h2>
        <div className="mt-6 divide-y divide-line rounded-xl border border-line bg-surface">
          {FAQ.map((f) => (
            <details key={f.q} className="group p-4">
              <summary className="cursor-pointer list-none font-medium">
                <span className="mr-2 inline-block text-muted transition group-open:rotate-90">›</span>
                {f.q}
              </summary>
              <p className="mt-2 pl-5 text-sm text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
