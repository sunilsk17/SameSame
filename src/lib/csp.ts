/**
 * Content-Security-Policy for every page, delivered as a <meta> tag because the site is static.
 *
 * The privacy promise rests on connect-src 'self': the browser refuses fetch, XHR, WebSocket and
 * beacon requests to any other origin, so no code on the page (ours, a dependency's or an
 * injected script's) can upload file contents. Images, frames and forms are locked down for the
 * same reason. Inline scripts and styles are allowed because Next.js's static export inlines its
 * bootstrap data; a meta policy cannot use per-request nonces.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");
