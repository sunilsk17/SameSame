import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy and how to verify it",
  description: "SameSame processes your files in your browser. Nothing is uploaded. Here is how to check that yourself in two minutes.",
};

export default function Privacy() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-[15px] leading-relaxed">
      <h1 className="text-3xl font-semibold tracking-tight">Privacy, and how to check it yourself</h1>
      <p className="mt-4 text-muted">
        SameSame is a static website. When you add a file, your browser reads it and a background worker in the same tab does the matching. There is no SameSame server that receives your files, their contents or the results.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Check it in two minutes</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted">
        <li>Open the tool, then open your browser&apos;s developer tools (F12, or Cmd+Option+I on a Mac) and choose the Network tab.</li>
        <li>Add your two files and press Reconcile. You will see no requests carrying your data; the only requests are for the page&apos;s own code and the sample files if you load them.</li>
        <li>For a stronger test, load the page, switch off Wi-Fi, and reconcile your files. It still works, because nothing needs the internet.</li>
      </ol>

      <h2 className="mt-8 text-xl font-semibold">What is stored, and where</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-muted">
        <li>Your files and results live only in the browser tab&apos;s memory and disappear when you close it.</li>
        <li>Saved recipes are stored in this browser&apos;s local storage. A recipe contains column names and settings, never row data. Clearing site data removes them.</li>
        <li>There are no cookies, no accounts and no analytics on this site.</li>
        <li>The Excel report you download is created on your device.</li>
      </ul>

      <h2 className="mt-8 text-xl font-semibold">Why it is built this way</h2>
      <p className="mt-3 text-muted">
        Reconciliation files hold bank transactions, customer names and payroll. Many firms are not allowed to paste client data into AI tools or upload it to unknown websites. Running everything locally removes that question.
      </p>
    </article>
  );
}
