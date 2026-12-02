import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";
import { TASKS } from "@/lib/tasks";

export const dynamic = "force-static";

/** Absolute URLs need NEXT_PUBLIC_SITE_URL at build time; without it the sitemap is empty. */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!SITE.url) return [];
  const base = SITE.url.replace(/\/$/, "");
  return ["/", "/app/", "/privacy/", ...TASKS.map((t) => `/${t.slug}/`)].map((path) => ({ url: base + path }));
}
