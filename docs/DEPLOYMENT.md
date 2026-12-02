# Deployment

SameSame builds to plain static files: `npm run build` writes `out/`, including the service worker (`out/sw.js`). Any static host works. No server, database or secrets are needed.

## Environment variables (all optional, build time)

| Variable | Example | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://samesame.example.com` | Absolute URLs for the sitemap, robots.txt and Open Graph. Without it the sitemap is empty. |
| `BASE_PATH` | `/SameSame` | Serve from a sub-path (needed for GitHub Pages project sites). The service worker and manifest follow it. |

## Vercel

`vercel.json` is included: it builds with `npm run build`, publishes `out/` as plain static files (so the service worker is deployed as built) and adds security headers.

1. Import the repository in Vercel. Keep the root directory; the settings come from `vercel.json`.
2. Add `NEXT_PUBLIC_SITE_URL` once you have a domain.

## Cloudflare Pages / Netlify

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `out` |
| Node version | 22 |

Both read `public/_headers` (copied to `out/_headers`), which adds the security headers.

## GitHub Pages

The workflow `.github/workflows/ci.yml` has a `deploy-pages` job that runs on `main` only when the repository variable `DEPLOY_PAGES` is `true`:

1. **Settings → Pages → Source: GitHub Actions.** Pages on a private repository needs a paid plan; public repositories are free.
2. **Settings → Secrets and variables → Actions → Variables:** add `DEPLOY_PAGES = true`.
3. Push to `main`. The job builds with `BASE_PATH=/<repository name>` and publishes `out/`.

GitHub Pages cannot send custom headers; the page's own `<meta>` policy still applies (everything except `frame-ancestors`).

## Security headers

Every page carries the Content-Security-Policy from `src/lib/csp.ts` as a `<meta>` tag. Hosts that support headers also get it from `public/_headers` or `vercel.json`, together with `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and a restrictive `Permissions-Policy`. A unit test keeps the three copies identical. If you host elsewhere, send the same headers, and serve `sw.js` with `Cache-Control: no-cache` so updates reach users promptly.

## After deploying

- Open `/app/`, load a sample, reconcile, and download the report.
- In the browser's developer tools, check the Network tab shows no requests while reconciling, and that the Console shows no CSP errors.
- Reload with the network off (developer tools → Network → Offline): the tool should still open and work.
- Submit the sitemap in Google Search Console once `NEXT_PUBLIC_SITE_URL` is set.
