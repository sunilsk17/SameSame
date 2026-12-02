import type { Metadata } from "next";
import { Reconciler } from "@/components/Reconciler";

export const metadata: Metadata = {
  title: "Reconcile two files",
  description: "Upload two Excel or CSV files and see every match, difference and missing row. Runs privately in your browser.",
};

export default function AppPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Reconcile two files</h1>
      <Reconciler />
    </div>
  );
}
