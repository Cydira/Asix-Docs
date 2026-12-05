# ASIX customer docs site (docs-site/)

A static, searchable, versioned documentation site built from the docs in this repo.
Search box top left, version picker top right, sidebar, "on this page" list, previous/next, light and dark theme, mobile menu.
No server and no database: plain files that GitHub Pages serves.

## What gets published
Only the pages listed in `docs.config.json` (47 pages in 6 sections). Everything else in `docs/` (design notes, plans, task logs, working notes) is **not** published.
To add or remove a page, edit that file: `slug` (URL name), `title`, `src` (file in the repo), `desc`.
`extract` publishes only one heading of a file (used for "Upgrade and rollback").

## Where it goes
Dev repo `ahsan520/ash-app-builder` -> workflow **Publish docs** -> customer repo `ahsan520/asix-versions`, folder `docs/` -> GitHub Pages -> `docs.cydira.com`.
Old versions stay in `docs/<version>/`; the picker lists them all.

### One-time setup
1. Copy this folder to the dev repo as `docs-site/` and `.github/workflows/publish-docs.yml` next to the other workflows.
2. In `eslint.config.js` change the ignores line to `ignores: ['node_modules/**', 'src/portal/**', 'ui/**', 'docs-site/**']` (the site script uses browser names, which the CI lint would reject).
3. Dev repo > Settings > Secrets > Actions: add `VERSIONS_REPO_TOKEN` (fine-grained token, repo `asix-versions`, Contents: read and write).
4. `asix-versions` > Settings > Pages: Deploy from branch `main`, folder `/docs`. Custom domain `docs.cydira.com` (the build writes the CNAME file); add a DNS CNAME record `docs` -> `ahsan520.github.io`.
5. Actions > Publish docs > Run workflow, version `1.0.0`.

### Each release
Run **Publish docs** with the release number. Tick "make latest" for the newest release; leave it off when you fix the docs of an older version.

## Run it on your computer
```
cd docs-site && npm ci
node build.mjs --version 1.0.0 --src .. --out dist --latest
python3 -m http.server -d dist 8080      # open http://localhost:8080
```

## Read build-report.txt before every publish
The build removes what only makes sense to the ASIX developers (test files, source paths, "Status/Built" lines, sections named Tests, "What is not proven", Routes, Tables ...) and turns links between docs into site links. That is a safety net, **not an edit**: the pages are still written by developers. The report lists what it removed and what is left (private IPs, script paths, mentions of docs that are not published). Fix those in the source docs; the next build picks it up.
