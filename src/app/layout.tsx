import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ServiceWorker } from "@/components/ServiceWorker";
import { CONTENT_SECURITY_POLICY } from "@/lib/csp";
import { BASE_PATH, SITE } from "@/lib/site";
import { TASKS } from "@/lib/tasks";
import "./globals.css";

const SOCIAL_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: `${SITE.name}: two spreadsheets in, every match, gap and mismatch out, nothing uploaded`,
};

export const metadata: Metadata = {
  title: { default: `${SITE.name}: compare and reconcile two spreadsheets privately`, template: `%s · ${SITE.name}` },
  description: SITE.description,
  metadataBase: SITE.url ? new URL(SITE.url) : undefined,
  // A plain file rather than the opengraph-image convention: with a sub-path (GitHub Pages) the
  // convention's URL gets the sub-path twice. Rendered by scripts/make-social-image.tsx.
  openGraph: { title: SITE.name, description: SITE.description, type: "website", siteName: SITE.name, images: [SOCIAL_IMAGE] },
  twitter: { card: "summary_large_image", title: SITE.name, description: SITE.description, images: [SOCIAL_IMAGE] },
  applicationName: SITE.name,
  appleWebApp: { title: SITE.name, capable: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f8f6" },
    { media: "(prefers-color-scheme: dark)", color: "#121211" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Production only: the dev server needs websockets and eval for hot reloading. */}
        {process.env.NODE_ENV === "production" ? <meta httpEquiv="Content-Security-Policy" content={CONTENT_SECURITY_POLICY} /> : null}
      </head>
      <body className="min-h-screen flex flex-col">
        <ServiceWorker basePath={BASE_PATH} />
        <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
            <Link href="/" className="flex items-center gap-2 font-semibold text-fg">
              <Logo className="h-7 w-7 text-accent" />
              <span className="text-lg tracking-tight">{SITE.name}</span>
            </Link>
            <nav className="ml-auto flex items-center gap-1 text-sm">
              <Link href="/#use-cases" className="hidden rounded-md px-3 py-2 text-muted hover:text-fg sm:block">
                Use cases
              </Link>
              <Link href="/privacy/" className="hidden rounded-md px-3 py-2 text-muted hover:text-fg sm:block">
                Privacy
              </Link>
              <Link href="/app/" className="rounded-md bg-accent px-3 py-2 font-medium text-accent-fg hover:opacity-90">
                Open the tool
              </Link>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:grid-cols-3">
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <Logo className="h-6 w-6 text-accent" /> {SITE.name}
              </div>
              <p className="mt-2 text-muted">Private, in-browser reconciliation for messy spreadsheets. Your files are processed on your device and never uploaded.</p>
            </div>
            <div>
              <div className="font-medium">Tasks</div>
              <ul className="mt-2 space-y-1">
                {TASKS.map((t) => (
                  <li key={t.slug}>
                    <Link href={`/${t.slug}/`} className="text-muted hover:text-fg">
                      {t.nav}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="font-medium">About</div>
              <ul className="mt-2 space-y-1">
                <li><Link href="/app/" className="text-muted hover:text-fg">Open the tool</Link></li>
                <li><Link href="/privacy/" className="text-muted hover:text-fg">Privacy and how to verify it</Link></li>
                <li><Link href="/#faq" className="text-muted hover:text-fg">FAQ</Link></li>
              </ul>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
