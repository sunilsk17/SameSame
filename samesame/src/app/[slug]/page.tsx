import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Reconciler } from "@/components/Reconciler";
import { TASK_BY_SLUG, TASKS } from "@/lib/tasks";

export const dynamicParams = false;

export function generateStaticParams() {
  return TASKS.map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const t = TASK_BY_SLUG[slug];
  if (!t) return {};
  return { title: t.title, description: t.metaDescription, alternates: { canonical: `/${t.slug}/` } };
}

export default async function TaskPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = TASK_BY_SLUG[slug];
  if (!t) notFound();
  const related = TASKS.filter((x) => x.slug !== t.slug).slice(0, 4);
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: t.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
      <h1 className="max-w-3xl text-3xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-3 max-w-3xl text-muted">{t.intro}</p>
      <div className="mt-6">
        <Reconciler initialPreset={t.preset} lockPreset />
      </div>
      <div className="mt-12 grid gap-10 md:grid-cols-2">
        <section>
          <h2 className="text-xl font-semibold">How to do it</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted">
            {t.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
        <section>
          <h2 className="text-xl font-semibold">Questions</h2>
          <dl className="mt-3 space-y-4 text-sm">
            {t.faq.map((f) => (
              <div key={f.q}>
                <dt className="font-medium">{f.q}</dt>
                <dd className="mt-1 text-muted">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="mt-12">
        <h2 className="text-xl font-semibold">Related</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {related.map((r) => (
            <Link key={r.slug} href={`/${r.slug}/`} className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm hover:border-accent">
              {r.nav}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
