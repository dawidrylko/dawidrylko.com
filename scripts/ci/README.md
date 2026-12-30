# scripts/ci

Zero-dependency CI helpers that run against the build output, not the source.

## `check-build-output.mjs`

Asserts the build-output contract on `dist/` after `pnpm build`:

- core pages (`index.html`, `404.html`),
- RSS feed (`rss.xml`) with an `<atom:link rel="self">`, at least one `<item>`
  and at least one `<enclosure>`,
- sitemap (`sitemap-index.xml` + `sitemap-0.xml`),
- PWA manifest (`manifest.webmanifest`) with name, colors and icons,
- Open Graph / Twitter Card meta on rendered HTML,
- the CV PDFs (`resume-pl.pdf`, `resume-en.pdf`) compiled from `resume/*.tex`:
  gitignored build output, so nothing else would notice them going missing.

Run locally after a build:

```bash
pnpm build
node scripts/ci/check-build-output.mjs
```

Exits non-zero and lists every problem when the contract is violated. In CI it
runs in the `build-contract` job against the shared build artifact, so it never
triggers its own build. Rendered-page audits (Lighthouse) and link integrity
(linkinator) live in separate jobs to keep responsibilities from overlapping.

## `check-seo-lengths.mjs`

Enforces the SEO length limits (mirrored in `src/lib/seo.ts`) on the rendered
pages: `<title>` ≤ 60 chars and `<meta name="description">` ≤ 160. App-owned
routes (`/`, `/blog/*`, `/about/`, `/contact/`, `/setup/`, `/metadata/`, `/files/`, `/publications/`)
fail the build; blog posts (author content from MDX frontmatter) are reported as
warnings only. Runs in the `build-contract` job.

```bash
pnpm build
node scripts/ci/check-seo-lengths.mjs
```

## `check-image-budget.mjs`

Fails when an emitted image exceeds the 1 MB per-file budget. Existing oversized
post images are grandfathered by source-name stem in `image-budget-baseline.json`,
so only **new** oversized images break the build. Runs in the `build-contract`
job. After intentionally optimising images, refresh the baseline:

```bash
pnpm build
node scripts/ci/check-image-budget.mjs                  # check
node scripts/ci/check-image-budget.mjs --update-baseline # regenerate baseline
```

## `check-share-image-size.mjs`

Fails when a page declares an `og:image:width` or `og:image:height` other than
the size of its `og:image` file. It reads PNG, JPEG and WebP; a missing or
unreadable file is an error, and so is a build in which no page declares a size.
Runs in the `build-contract` job.

```bash
pnpm build
node scripts/ci/check-share-image-size.mjs
```

## `check-bundle-budget.mjs`

Fails when any single page references more than 260 KB of `/_astro/*.js` up front
(module scripts + modulepreload links). Mermaid's per-diagram chunks load at
runtime and are not counted. Catches a heavy dependency that starts shipping
site-wide. Runs in the `build-contract` job.

```bash
pnpm build
node scripts/ci/check-bundle-budget.mjs
```

## `check-lang-attributes.mjs`

Locks the PL/EN language strategy (mirrored in `src/lib/i18n.ts`) on the rendered
pages: every indexable page declares a supported `<html lang>` (en, pl) with an
agreeing `og:locale`, the English shell routes (`/`, `/about/`, `/contact/`,
`/setup/`, `/metadata/`, `/files/`, `/publications/`) stay `lang=en` while the blog, post and tag
routes stay `lang=pl`, and indexable pages self-reference their language via
`hreflang` + `x-default` (only dead-end pages, i.e. `noindex, nofollow`, emit none). Runs in the `build-contract`
job.

```bash
pnpm build
node scripts/ci/check-lang-attributes.mjs
```

## `check-no-ai-attribution.mjs`

Enforces the no-AI-attribution rule from `CLAUDE.md`: fails if a commit message
or the PR title/description contains `Co-Authored-By: Claude`, `Claude-Session`,
"Generated with Claude Code", a `🤖 Generated` footer, a `claude.ai/code` link,
etc.

Runs in CI in the `attribution` job on `pull_request`. The PR title and body are
passed via env (never interpolated into a shell command); commit messages are
read from `git log BASE_SHA..HEAD_SHA`. Run it locally against a range:

```bash
BASE_SHA=origin/master HEAD_SHA=HEAD node scripts/ci/check-no-ai-attribution.mjs
```

## `check-autofix-paths.mjs`

Path guard for the Dependabot autofix patch (README > "Dependency updates").
Reads paths from stdin, one per line or as `git apply --numstat` output, and
fails when any of them sits under `content/`, `.github/` or `.husky/`, or is the
manifest, the lockfile, `pnpm-workspace.yaml`, `.npmrc` or `.nvmrc`. The
`autofix-push` job runs it from the pull request head before applying the patch,
so the patch cannot rewrite its own guard.

```bash
git diff --name-only | node scripts/ci/check-autofix-paths.mjs
```
