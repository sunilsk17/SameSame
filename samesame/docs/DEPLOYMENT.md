# Deployment

SameSame builds to plain static files (`npm run build` → `out/`). Any static host works. No server, database or environment secrets are needed.

## Environment variables (all optional, build time)

| Variable | Example | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://samesame.app` | Absolute URLs for the sitemap, robots.txt and Open Graph. Without it the sitemap is empty. |
| `BASE_PATH` | `/Exploration` | Serve from a sub-path (needed for GitHub Pages project sites). |

## Vercel (recommended)

1. Import the repository in Vercel.
2. Set **Root Directory** to `samesame`. The framework is detected as Next.js and `output: "export"` is respected.
3. Add `NEXT_PUBLIC_SITE_URL` once you have a domain.

Private repositories work on Vercel's free plan.

## Cloudflare Pages / Netlify

| Setting | Value |
| --- | --- |
| Root / base directory | `samesame` |
| Build command | `npm run build` |
| Output directory | `out` |
| Node version | 22 |

## GitHub Pages

The workflow `.github/workflows/samesame.yml` contains a `deploy-pages` job that only runs on `main` when the repository variable `DEPLOY_PAGES` is `true`. To use it:

1. **Settings → Pages → Source: GitHub Actions.** Pages on a private repository needs a paid GitHub plan; otherwise make the repository public or use Vercel.
2. **Settings → Secrets and variables → Actions → Variables:** add `DEPLOY_PAGES = true`.
3. Push to `main`. The job builds with `BASE_PATH=/<repo name>` and publishes `out/`.

This was not switched on automatically because publishing a site is your decision.

## After deploying

- Open `/app/`, load a sample, reconcile, and download the report.
- In the browser's Network tab, confirm that reconciling makes no requests.
- Submit the sitemap in Google Search Console once `NEXT_PUBLIC_SITE_URL` is set.
