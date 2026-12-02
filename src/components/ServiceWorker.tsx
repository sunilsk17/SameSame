"use client";
import { useEffect } from "react";

/**
 * Registers the service worker written by scripts/postbuild.mjs, so the site opens and works
 * with no connection after the first visit. Production builds only.
 */
export function ServiceWorker({ basePath }: { basePath: string }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(`${basePath}/sw.js`, { scope: `${basePath}/` }).catch(() => {
      // Not fatal: the page still works online, it just will not open offline.
    });
  }, [basePath]);
  return null;
}
