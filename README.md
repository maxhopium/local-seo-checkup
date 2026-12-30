# Local SEO Checkup

A fast, free, static local SEO on-page checkup & competitor comparison tool built for GitHub Pages (`maxhopium/local-seo-checkup`) with one tiny free Cloudflare Worker fetch proxy and a zero-backend Paste-HTML fallback.

The repository is [maxhopium/local-seo-checkup](https://github.com/maxhopium/local-seo-checkup), served at https://maxhopium.github.io/local-seo-checkup/.

## What it checks

- HTTP → HTTPS redirect (live mode)
- `/robots.txt` presence (informational note only) & `/sitemap.xml` presence (live mode)
- `<title>` length + optional business name & city match
- Meta description length
- H1 count & H2/H3 heading outline
- Canonical tag & mobile viewport meta tag
- Open Graph tags (`og:title`, `og:description`, `og:image`)
- Image `alt` text coverage
- Click-to-call phone (`tel:` + phone patterns) & street address (NAP)
- `LocalBusiness` / `Organization` JSON-LD schema (handles `@graph`, arrays, subtypes, and malformed JSON safely)
- Google Maps embed detection
- Optional client-side Google PageSpeed Insights v5 mobile speed check (degrades cleanly on HTTP 429)

## Files

- `index.html` — Static frontend (no build step)
- `parser.js` — Pure browser + Node HTML parser & 0–100 scoring engine
- `worker.js` — Single-file Cloudflare Worker proxy with SSRF guard, 8s timeout, 1.5 MB cap, and strict CORS
- `privacy.html`, `robots.txt`, `sitemap.xml`, `.nojekyll` — Launch & GitHub Pages files
- `test-unit.js` — Node unit tests
- `test-smoke.js` — Local server + real worker + headless Chrome smoke test suite
- `scripts/leak-check.js` — Zero-dependency check for private strings in git-tracked files

## Running tests locally

```bash
node test-unit.js
node test-smoke.js
```

## Checking for private information

Set the strings to look for in the `LEAK_STRINGS` environment variable (separated by commas or newlines), or put one string per line in a gitignored `.leakcheck` file at the repository root. You can also use both. The check scans all git-tracked text files case-insensitively. It prints `file:line` for each hit and exits with status 1 if anything matches, 0 if the files are clean, and 2 if no strings are configured or the check cannot run.

```bash
LEAK_STRINGS='a,b' node scripts/leak-check.js
```

## Deploying

The Cloudflare Worker URL is optional. `DEFAULT_WORKER_URL` is currently empty, so the site runs in Paste-HTML mode until a Worker is set up.

1. Push this folder to `maxhopium/local-seo-checkup` on GitHub and enable GitHub Pages from `main` root (`/`). The site is served at https://maxhopium.github.io/local-seo-checkup/.
2. Optional: to enable live URL checks, paste `worker.js` into a free Cloudflare Worker in the Cloudflare dashboard and deploy it.
3. Optional: copy the deployed `https://<worker-name>.<subdomain>.workers.dev` URL into `DEFAULT_WORKER_URL` inside `index.html`.
