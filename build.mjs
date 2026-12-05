#!/usr/bin/env node
// Builds ONE documentation version into a static, searchable site.
//   node build.mjs --version 1.0.0 [--src ..] [--out dist] [--label "1.0.0"] [--latest] [--date YYYY-MM-DD]
// Only the pages listed in docs.config.json are published. Existing versions already in --out are kept,
// so --out can be the docs/ folder of the customer-facing (versions) repo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const VERSION = opt('version');
if (!VERSION || VERSION === true || !/^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/.test(VERSION)) { console.error('Usage: node build.mjs --version X.Y.Z [--src REPO] [--out DIR] [--latest]'); process.exit(2); }
const SRC = path.resolve(here, opt('src', '..'));
const OUT = path.resolve(here, opt('out', 'dist'));
const LABEL = opt('label', VERSION);
const DATE = opt('date', new Date().toISOString().slice(0, 10));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'docs.config.json'), 'utf8'));

const pages = cfg.sections.flatMap(s => s.pages.map(p => ({ ...p, section: s.title })));
const slugs = new Set(pages.map(p => p.slug));
const bySrc = new Map(pages.map(p => [path.basename(p.src), p.slug]));
const report = [];
const warn = (slug, msg) => report.push(`[${slug}] ${msg}`);

const slugify = t => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = s => s.replace(/`/g, '').replace(/\*\*|__/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

const TASK = /\s*\((?:tasks?\s+)?[A-Z]{1,3}\d+[a-z]?(?:(?:,|\s)+(?:to|and|,)?\s*[A-Z]{1,3}\d+[a-z]?)*(?:,\s*(?:built\s+)?\d{4}-\d{2}-\d{2})?\)/g;

function installTxtToMd(txt) {
  const out = []; let code = false;
  for (const line of txt.replace(/\r/g, '').split('\n')) {
    const isCmd = /^ {5,}\S/.test(line);
    if (isCmd && !code) { out.push('```'); code = true; }
    if (!isCmd && code && line.trim() !== '') { out.push('```'); code = false; }
    out.push(isCmd ? line.replace(/^ {5}/, '') : line.replace(/^ {1,4}(?=\S)/, ''));
  }
  if (code) out.push('```');
  let md = out.join('\n').trim().split('\n');
  md[0] = '# ' + md[0].replace(/^ASIX Platform:\s*/, '');
  return md.join('\n').replace(/^(\d+)\. (.+)$/gm, '## $1. $2');
}

function extract(md, heading, slug) {
  const lines = md.split('\n'); let start = -1, level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
    if (m && m[2].replace(TASK, '').trim() === heading) { start = i; level = m[1].length; break; }
  }
  if (start < 0) { warn(slug, `extract heading not found: "${heading}" (whole file published)`); return md; }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) { const m = /^(#{1,6})\s/.exec(lines[i]); if (m && m[1].length <= level) { end = i; break; } }
  return lines.slice(start + 1, end).join('\n').trim();
}


const HTML_OK = new Set('a abbr b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre s small span strong sub summary sup table tbody td tfoot th thead tr u ul'.split(' '));
const DEV = [/\btests?\/[\w./-]+/, /\bsrc\/[\w./-]+/, /\bdev\/[\w./-]+\.(?:sh|js|yml)/, /\bscripts\/(?!deploy\/|release\/INSTALL)[\w./-]+/, /\.test\.js\b/, /\bk8s\/[\w./-]+/, /\bDockerfile\b/, /\bnpm (?:test|run)\b/, /\bparallel-work\b/, /\bClaude\b/];
const DOCREF = /(?:\bdocs\/)?[A-Za-z0-9-]+\.md\b/;

// Applies fn to prose only: fenced code blocks and `inline code` are left alone.
function prose(md, fn) {
  let fence = false;
  return md.split('\n').map(line => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return line; }
    if (fence) return line;
    return line.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part : fn(part))).join('');
  }).join('\n');
}

// Drops sentences that only make sense to the people who build ASIX (test files, source paths, internal doc names).
function cleanDev(md, slug) {
  let dropped = 0, rows = 0;
  const bad = t => DEV.some(re => re.test(t)) || (DOCREF.test(t) && !/\]\(#\//.test(t));
  let fence = false;
  const out = [];
  for (const line of md.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; out.push(line); continue; }
    if (fence || !line.trim() || /^#{1,6}\s/.test(line)) { out.push(line); continue; }
    if (/^\s*\|/.test(line)) { if (/^\s*\|[\s:|-]+\|\s*$/.test(line) || !bad(line)) out.push(line); else rows++; continue; }
    const m = /^(\s*(?:[-*+]|\d+\.)\s+)?(.*)$/.exec(line);
    const lead = m[1] || '', body = m[2];
    const parts = body.split(/(?<=[.!?:;])\s+(?=[A-Z*_`(\[])/);
    const keep = parts.filter(p => { if (bad(p)) { dropped++; return false; } return true; });
    if (!keep.length) continue;
    out.push(lead + keep.join(' '));
  }
  // tables left with a header and no rows, and headings left with nothing under them
  let txt = out.join('\n');
  txt = txt.replace(/^\s*\|[^\n]*\|\s*\n\s*\|[\s:|-]+\|\s*(?=\n[ \t]*\n|\n#|\s*(?![\s\S]))/gm, '');
  for (let k = 0; k < 3; k++) txt = txt.replace(/^#{2,6}\s[^\n]*\n(?:\s*\n)*(?=#{1,6}\s|$(?![\s\S]))/gm, '');
  txt = txt.replace(/\n{3,}/g, '\n\n');
  out.length = 0; out.push(txt);
  if (dropped || rows) warn(slug, `removed ${dropped} developer-only sentence(s) and ${rows} table row(s) (test files, source paths, internal docs)`);
  return out.join('\n');
}

const DROP_HEADINGS = /^(tests?(?: and .*)?|what is not proven.*|where it sits|files?|source files|not proven.*|how it was checked|checked (?:with|against).*|status|built|done|what is built|why|open points?|next steps?|still to do|not done.*|not built.*|tables(?: and code)?|routes|migrations?|schema)$/i;
function dropSections(md, slug) {
  const lines = md.split('\n'); const out = []; let skip = 0, fence = false, n = 0;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && /^(#{2,4})\s+(.*)$/.exec(line);
    if (m) {
      const lvl = m[1].length;
      if (skip && lvl <= skip) skip = 0;
      if (!skip && DROP_HEADINGS.test(m[2].replace(/[*_`]/g, '').trim())) { skip = lvl; n++; continue; }
    }
    if (!skip) out.push(line);
  }
  if (n) warn(slug, `removed ${n} developer-only section(s) (tests, "what is built", "not proven", ...)`);
  return out.join('\n');
}

function sanitize(md, page) {
  const slug = page.slug;
  md = md.replace(/\r/g, '');
  let dropped = 0;
  md = md.split('\n').filter(l => {
    if (/^\s*(\*\*)?(Status:|Built \d{4}-|Built on \d{4}-)/.test(l)) { dropped++; return false; }
    return true;
  }).join('\n');
  if (dropped) warn(slug, `removed ${dropped} internal status/"built" line(s)`);
  md = md.replace(/^(#{1,6}\s.*)$/gm, h => h.replace(TASK, '').replace(/\s*\([A-Z]{1,3}\d+[a-z]?(?:-\d+[a-z]?)?\b[^)]*\)/g, ''));
  md = md.replace(/\(\s*(?:task|tasks)\s+[A-Z]{1,3}\d+[a-z]?[^)]*\)/g, '');
  md = md.replace(/\s*\((?:see|details in|more in|in|from)?\s*`?(?:docs\/)?[A-Za-z0-9-]+\.md`?[^)]*\)/g, m => /\]\(#\//.test(m) ? m : '');
  md = prose(md, t => t.replace(/\basix1\b/g, 'the ASIX server'));
  // links between docs
  md = md.replace(/\[([^\]]+)\]\(((?:\.\/|\.\.\/|docs\/)?[A-Za-z0-9._-]+\.md)(#[^)]*)?\)/g, (all, text, file, anchor) => {
    const target = bySrc.get(path.basename(file));
    if (target) return `[${text}](#/${VERSION}/${target}${anchor ? '/' + anchor.slice(1) : ''})`;
    warn(slug, `link to unpublished doc kept as plain text: ${file}`);
    return text;
  });
  // bare `docs/x.md` mentions in code spans
  md = md.replace(/`(?:docs\/)?([A-Za-z0-9-]+)\.md`/g, (all, name) => {
    const target = bySrc.get(name + '.md');
    if (target) return `[${pages.find(p => p.slug === target).title}](#/${VERSION}/${target})`;
    warn(slug, `mention of unpublished doc: ${name}.md`);
    return all;
  });
  md = dropSections(md, slug);
  md = cleanDev(md, slug);
  md = prose(md, t => t.replace(/<(\/?)([A-Za-z][\w-]*)>/g, (a, sl, tag) => HTML_OK.has(tag.toLowerCase()) ? a : `&lt;${sl}${tag}&gt;`));
  // same-page anchors -> routed anchors
  md = md.replace(/\]\(#(?!\/)([^)]+)\)/g, (a, id) => `](#/${VERSION}/${slug}/${id})`);
  // leftovers worth a human look
  const flags = [[/\basix1\b/g, 'asix1 (internal host)'], [/\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+/g, 'private IP'], [/\bahsan\w*/gi, 'personal name'], [/\bTODO\b|\bFIXME\b/g, 'TODO'], [/\bscripts\/[\w./-]+/g, 'script path (check it ships with the bundle)']];
  for (const [re, label] of flags) { const n = (md.match(re) || []).length; if (n) warn(slug, `still mentions ${label} x${n}`); }
  return md;
}

const toc = [];
const marked = new Marked({ gfm: true, breaks: false });
marked.use({ renderer: {
  heading({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    const id = slugify(text); let n = 1, uniq = id;
    while (toc.seen.has(uniq)) uniq = `${id}-${++n}`;
    toc.seen.add(uniq);
    if (depth === 2 || depth === 3) toc.push({ id: uniq, text: text.replace(/<[^>]+>/g, ''), depth });
    toc.heads.push({ id: uniq, text: text.replace(/<[^>]+>/g, '') });
    return `<h${depth} id="${uniq}">${text}<a class="anchor" href="#/${VERSION}/${toc.slug}/${uniq}" aria-label="Link to this section">#</a></h${depth}>\n`;
  },
  code({ text, lang }) {
    return `<div class="code"><button class="copy" type="button" aria-label="Copy code">Copy</button><pre><code${lang ? ` class="language-${esc(lang)}"` : ''}>${esc(text)}</code></pre></div>\n`;
  },
  link({ href, title, tokens }) {
    const t = this.parser.parseInline(tokens);
    const ext = /^https?:\/\//i.test(href);
    return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${t}</a>`;
  }
}});

fs.mkdirSync(path.join(OUT, VERSION, 'pages'), { recursive: true });
const manifest = { version: VERSION, label: LABEL, built: DATE, product: cfg.product, sections: [] };
const search = [];

for (const s of cfg.sections) {
  const sec = { title: s.title, blurb: s.blurb || '', pages: [] };
  for (const p of s.pages) {
    const file = path.join(SRC, p.src);
    if (!fs.existsSync(file)) { warn(p.slug, `source missing: ${p.src} (page skipped)`); continue; }
    let md = fs.readFileSync(file, 'utf8');
    if (p.src.endsWith('.txt')) md = installTxtToMd(md);
    if (p.extract) md = extract(md, p.extract, p.slug);
    md = md.replace(/^\s*# .*\n/, ''); // our page title replaces the first H1
    md = sanitize(md, p);
    toc.length = 0; toc.heads = []; toc.seen = new Set(); toc.slug = p.slug;
    let html = marked.parse(md);
    html = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<table/g, '<div class="tw"><table').replace(/<\/table>/g, '</table></div>');
    fs.writeFileSync(path.join(OUT, VERSION, 'pages', p.slug + '.json'), JSON.stringify({ slug: p.slug, title: p.title, section: s.title, html, toc: [...toc] }));
    const text = plain(md).replace(/[#>|*_]/g, ' ').replace(/```/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60000);
    search.push({ s: p.slug, t: p.title, g: s.title, h: [...toc.heads], x: text });
    sec.pages.push({ slug: p.slug, title: p.title, desc: p.desc || '' });
  }
  if (sec.pages.length) manifest.sections.push(sec);
}
fs.writeFileSync(path.join(OUT, VERSION, 'manifest.json'), JSON.stringify(manifest));
fs.writeFileSync(path.join(OUT, VERSION, 'search.json'), JSON.stringify(search));

// versions.json (keeps what is already there)
const vf = path.join(OUT, 'versions.json');
let versions = { latest: VERSION, versions: [] };
try { versions = JSON.parse(fs.readFileSync(vf, 'utf8')); } catch {}
versions.versions = versions.versions.filter(v => v.version !== VERSION);
versions.versions.push({ version: VERSION, label: LABEL, date: DATE });
const key = v => v.version.split(/[.-]/).map(x => (/^\d+$/.test(x) ? x.padStart(8, '0') : x)).join('.');
versions.versions.sort((a, b) => key(b).localeCompare(key(a)));
if (opt('latest') === true || !versions.latest || !versions.versions.some(v => v.version === versions.latest)) versions.latest = VERSION;
fs.writeFileSync(vf, JSON.stringify(versions, null, 1));

// shell
for (const f of ['index.html', 'docs.css', 'docs.js']) fs.copyFileSync(path.join(here, 'site', f), path.join(OUT, f));
fs.writeFileSync(path.join(OUT, 'config.json'), JSON.stringify({ product: cfg.product, company: cfg.company, siteUrl: cfg.siteUrl, downloadsUrl: cfg.downloadsUrl, supportEmail: cfg.supportEmail, intro: cfg.intro }));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
if (cfg.cname) fs.writeFileSync(path.join(OUT, 'CNAME'), cfg.cname + '\n');

fs.writeFileSync(path.join(here, 'build-report.txt'), report.join('\n') + '\n');
console.log(`Built ${search.length} pages for version ${VERSION} into ${OUT}`);
console.log(report.length ? `${report.length} review note(s) in build-report.txt` : 'No review notes');
