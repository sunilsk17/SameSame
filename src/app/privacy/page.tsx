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
        <li>The reports you download (Excel or CSV) are created on your device.</li>
        <li>So that the site opens offline, your browser keeps a copy of the site&apos;s own files (pages, code, icons and the sample files). It never stores your files or results there.</li>
      </ul>

      <h2 className="mt-8 text-xl font-semibold">Enforced by your browser, not just promised</h2>
      <p className="mt-3 text-muted">
        Every page carries a Content-Security-Policy that allows connections only to this site itself (<code className="text-fg">connect-src &apos;self&apos;</code>). Your browser
        refuses any attempt by code on the page, including a bug or a compromised library, to send data to another server, and blocks images, frames and forms that could carry
        it out. You can see the policy in the page source or in your browser&apos;s developer tools under Security.
      </p>
      <p className="mt-3 text-muted">
        The source code is open, so anyone can check what the page does. Automated tests check on every change that no request carries file contents.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Why it is built this way</h2>
      <p className="mt-3 text-muted">
        Reconciliation files hold bank transactions, customer names and payroll. Many firms are not allowed to paste client data into AI tools or upload it to unknown websites. Running everything locally removes that question.
      </p>
    </article>
  );
}
