(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { cfg: {}, versions: null, ver: null, manifests: {}, searchIdx: {}, pages: {}, flat: [] };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  /* ---------- theme ---------- */
  (function () {
    var t = store('docs-theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    $('themeBtn').onclick = function () {
      var cur = document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
      var nx = cur === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', nx); store('docs-theme', nx);
    };
  })();

  /* ---------- routing ---------- */
  function parse() {
    var h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    var p = h.split('/');
    return { ver: p[0] || null, slug: p[1] || null, anchor: p.slice(2).join('/') || null };
  }
  function href(ver, slug, anchor) { return '#/' + ver + (slug ? '/' + slug + (anchor ? '/' + anchor : '') : ''); }

  function loadVersion(ver) {
    if (state.manifests[ver]) return Promise.resolve(state.manifests[ver]);
    return getJSON(ver + '/manifest.json').then(function (m) { state.manifests[ver] = m; return m; });
  }
  function loadPage(ver, slug) {
    var k = ver + '/' + slug;
    if (state.pages[k]) return Promise.resolve(state.pages[k]);
    return getJSON(ver + '/pages/' + slug + '.json').then(function (p) { state.pages[k] = p; return p; });
  }
  function flatten(m) { var a = []; m.sections.forEach(function (s) { s.pages.forEach(function (p) { a.push({ slug: p.slug, title: p.title, section: s.title }); }); }); return a; }

  /* ---------- render ---------- */
  function renderNav(m, slug) {
    var h = '<h4><a href="' + href(m.version) + '" class="' + (!slug ? 'on' : '') + '" style="padding-left:0">Overview</a></h4>';
    m.sections.forEach(function (s) {
      h += '<h4>' + esc(s.title) + '</h4>';
      s.pages.forEach(function (p) { h += '<a href="' + href(m.version, p.slug) + '"' + (p.slug === slug ? ' class="on" aria-current="page"' : '') + '>' + esc(p.title) + '</a>'; });
    });
    $('side').innerHTML = h;
  }
  function renderHome(m) {
    var first = m.sections[0] && m.sections[0].pages[0];
    var h = '<div class="home"><span class="chip">Version ' + esc(m.label) + '</span><h1>' + esc(state.cfg.product || 'ASIX') + ' documentation</h1>' +
      '<p class="lead">' + esc(state.cfg.intro || '') + '</p><div class="start">' +
      (first ? '<a class="btn" href="' + href(m.version, first.slug) + '">Start with the install guide</a>' : '') +
      '<a class="btn alt" href="' + esc(state.cfg.downloadsUrl || '#') + '" target="_blank" rel="noopener">Download a release</a></div><div class="grid">';
    m.sections.forEach(function (s) {
      h += '<section class="card"><h3>' + esc(s.title) + '</h3><p>' + esc(s.blurb) + '</p><ul>';
      s.pages.forEach(function (p) { h += '<li><a href="' + href(m.version, p.slug) + '">' + esc(p.title) + '</a></li>'; });
      h += '</ul></section>';
    });
    h += '</div><p class="foot">Need help? <a href="mailto:' + esc(state.cfg.supportEmail || '') + '">' + esc(state.cfg.supportEmail || '') + '</a> &middot; Docs built ' + esc(m.built) + '</p></div>';
    $('view').innerHTML = h; $('toc').innerHTML = '';
    document.title = (state.cfg.product || 'ASIX') + ' documentation ' + m.label + ' | ' + (state.cfg.company || 'Cydira');
  }
  function renderPage(m, pg, anchor) {
    var i = state.flat.findIndex(function (p) { return p.slug === pg.slug; });
    var prev = state.flat[i - 1], next = state.flat[i + 1];
    var h = '<article><div class="crumb">' + esc(pg.section) + '</div><h1>' + esc(pg.title) + '</h1>' + pg.html + '</article><div class="pn">' +
      (prev ? '<a href="' + href(m.version, prev.slug) + '"><small>&larr; Previous</small>' + esc(prev.title) + '</a>' : '<span></span>') +
      (next ? '<a class="nx" href="' + href(m.version, next.slug) + '"><small>Next &rarr;</small>' + esc(next.title) + '</a>' : '') + '</div>' +
      '<p class="foot">Questions? <a href="mailto:' + esc(state.cfg.supportEmail || '') + '?subject=' + encodeURIComponent('Docs question: ' + pg.title) + '">' + esc(state.cfg.supportEmail || '') + '</a></p>';
    $('view').innerHTML = h;
    var t = '';
    if (pg.toc.length > 1) { t = '<h5>On this page</h5>'; pg.toc.forEach(function (x) { t += '<a class="l' + x.depth + '" data-id="' + esc(x.id) + '" href="' + href(m.version, pg.slug, x.id) + '">' + esc(x.text) + '</a>'; }); }
    $('toc').innerHTML = t;
    document.title = pg.title + ' | ' + (state.cfg.product || 'ASIX') + ' ' + m.label + ' | ' + (state.cfg.company || 'Cydira');
    scrollSpy();
  }
  function renderMissing(m, slug) {
    $('view').innerHTML = '<article><h1>Page not found</h1><p>There is no page called <code>' + esc(slug) + '</code> in version ' + esc(m.label) + '. Try the search box, or go to the <a href="' + href(m.version) + '">overview</a>.</p></article>';
    $('toc').innerHTML = '';
  }
  function scrollToAnchor(a) {
    if (!a) { window.scrollTo(0, 0); return; }
    var el = document.getElementById(a); if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
  }

  var spyOn = false;
  function scrollSpy() {
    if (spyOn) return; spyOn = true;
    window.addEventListener('scroll', function () {
      var links = document.querySelectorAll('#toc a[data-id]'); if (!links.length) return;
      var cur = null;
      links.forEach(function (l) { var el = document.getElementById(l.getAttribute('data-id')); if (el && el.getBoundingClientRect().top < 110) cur = l; });
      links.forEach(function (l) { l.classList.toggle('on', l === cur); });
    }, { passive: true });
  }

  function route() {
    var r = parse(), latest = state.versions.latest;
    var known = state.versions.versions.map(function (v) { return v.version; });
    var ver = known.indexOf(r.ver) >= 0 ? r.ver : latest;
    if (r.ver !== ver) { location.replace(href(ver)); return; }
    closeMenu();
    loadVersion(ver).then(function (m) {
      state.ver = ver; state.flat = flatten(m);
      $('ver').value = ver;
      var b = $('banner');
      if (ver !== latest) { b.hidden = false; b.innerHTML = 'You are reading the docs for version <b>' + esc(m.label) + '</b>. <a href="' + href(latest, r.slug && state.flat.some(function (p) { return p.slug === r.slug; }) ? r.slug : '') + '">Switch to the latest version</a>.'; } else b.hidden = true;
      renderNav(m, r.slug);
      if (!r.slug) { renderHome(m); window.scrollTo(0, 0); return; }
      if (!state.flat.some(function (p) { return p.slug === r.slug; })) { renderMissing(m, r.slug); return; }
      return loadPage(ver, r.slug).then(function (pg) { renderPage(m, pg, r.anchor); scrollToAnchor(r.anchor); });
    }).catch(function (e) {
      $('view').innerHTML = '<article><h1>Could not load the documentation</h1><p>Please refresh the page. If this keeps happening, contact <a href="mailto:' + esc(state.cfg.supportEmail || '') + '">' + esc(state.cfg.supportEmail || '') + '</a>.</p></article>';
      if (window.console) console.error(e);
    });
  }

  /* ---------- version select ---------- */
  function initVersions() {
    var sel = $('ver'); sel.innerHTML = '';
    state.versions.versions.forEach(function (v) {
      var o = document.createElement('option'); o.value = v.version; o.textContent = 'v' + v.label + (v.version === state.versions.latest ? ' (latest)' : ''); sel.appendChild(o);
    });
    sel.onchange = function () {
      var r = parse(), to = sel.value;
      loadVersion(to).then(function (m) {
        var has = r.slug && flatten(m).some(function (p) { return p.slug === r.slug; });
        location.hash = href(to, has ? r.slug : '');
      });
    };
  }

  /* ---------- search ---------- */
  var box = $('q'), out = $('results'), hits = [], sel = -1, timer = null;
  function loadSearch(ver) {
    if (state.searchIdx[ver]) return Promise.resolve(state.searchIdx[ver]);
    return getJSON(ver + '/search.json').then(function (a) {
      a.forEach(function (d) { d.tl = d.t.toLowerCase(); d.xl = d.x.toLowerCase(); d.h.forEach(function (h) { h.l = h.text.toLowerCase(); }); });
      state.searchIdx[ver] = a; return a;
    });
  }
  function words(q) { return q.toLowerCase().split(/[^a-z0-9\u00c0-\uffff._-]+/).filter(Boolean); }
  function count(hay, w) { var n = 0, i = -1; while ((i = hay.indexOf(w, i + 1)) >= 0 && n < 8) n++; return n; }
  function snippet(d, ws) {
    var pos = -1; ws.forEach(function (w) { var i = d.xl.indexOf(w); if (i >= 0 && (pos < 0 || i < pos)) pos = i; });
    if (pos < 0) return esc(d.x.slice(0, 150));
    var s = Math.max(0, pos - 60), e = Math.min(d.x.length, pos + 120);
    var t = esc(d.x.slice(s, e));
    ws.forEach(function (w) { t = t.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); });
    return (s > 0 ? '\u2026' : '') + t + (e < d.x.length ? '\u2026' : '');
  }
  function run(q) {
    var ws = words(q);
    if (!ws.length) { close(); return; }
    loadSearch(state.ver || state.versions.latest).then(function (idx) {
      var res = [];
      idx.forEach(function (d) {
        var score = 0, ok = true, bestH = null, bestHs = 0;
        ws.forEach(function (w) {
          var s = 0;
          var ti = d.tl.indexOf(w);
          if (ti >= 0) s += 20 + (ti === 0 ? 10 : 0) + (d.tl === w ? 10 : 0);
          var hc = 0; d.h.forEach(function (h) { if (h.l.indexOf(w) >= 0 && hc < 2) { s += 4; hc++; } });
          s += Math.min(count(d.xl, w), 5);
          if (!s) ok = false; score += s;
        });
        if (!ok) return;
        d.h.forEach(function (h) { var m = ws.filter(function (w) { return h.l.indexOf(w) >= 0; }).length; if (m > bestHs) { bestHs = m; bestH = h; } });
        res.push({ d: d, score: score + (ws.length > 1 && d.tl.indexOf(ws.join(' ')) >= 0 ? 10 : 0), h: bestHs === ws.length ? bestH : null });
      });
      res.sort(function (a, b) { return b.score - a.score; });
      hits = res.slice(0, 8).map(function (r) { return { slug: r.d.s, anchor: r.h ? r.h.id : '', title: r.d.t, sec: r.d.g, head: r.h ? r.h.text : '', snip: snippet(r.d, ws) }; });
      sel = hits.length ? 0 : -1; draw(q);
    }).catch(function () { out.hidden = false; out.innerHTML = '<div class="none">Search is not available right now.</div>'; });
  }
  function draw(q) {
    out.hidden = false;
    if (!hits.length) { out.innerHTML = '<div class="none">No results for \u201c' + esc(q) + '\u201d. Try fewer or different words.</div>'; return; }
    out.innerHTML = hits.map(function (h, i) {
      return '<a role="option" id="r' + i + '" class="' + (i === sel ? 'on' : '') + '" href="' + href(state.ver, h.slug, h.anchor) + '"><div class="rt">' + esc(h.title) + (h.head ? ' <span style="color:var(--muted);font-weight:400">\u203a ' + esc(h.head) + '</span>' : '') + '</div><div class="rs">' + esc(h.sec) + '</div><div class="rx">' + h.snip + '</div></a>';
    }).join('');
    box.setAttribute('aria-activedescendant', sel >= 0 ? 'r' + sel : '');
  }
  function close() { out.hidden = true; hits = []; sel = -1; }
  box.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { run(box.value); }, 90); });
  box.addEventListener('focus', function () { $('kbd').style.display = 'none'; if (box.value) run(box.value); loadSearch(state.ver || state.versions.latest).catch(function () {}); });
  box.addEventListener('blur', function () { $('kbd').style.display = ''; });
  box.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!hits.length) return; e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; draw(box.value); var el = $('r' + sel); if (el) el.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); location.hash = href(state.ver, hits[sel].slug, hits[sel].anchor); close(); box.blur(); }
    else if (e.key === 'Escape') { close(); box.blur(); }
  });
  out.addEventListener('mousedown', function (e) { e.preventDefault(); });
  out.addEventListener('click', function () { close(); box.blur(); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.search')) close(); });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); box.focus(); box.select(); }
  });

  /* ---------- misc ---------- */
  function closeMenu() { $('side').classList.remove('open'); $('scrim').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); }
  $('menuBtn').onclick = function () { var o = !$('side').classList.contains('open'); $('side').classList.toggle('open', o); $('scrim').hidden = !o; this.setAttribute('aria-expanded', String(o)); };
  $('scrim').onclick = closeMenu;
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.copy'); if (!b) return;
    var code = b.parentNode.querySelector('code').textContent;
    function done() { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1400); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, function () {});
    else { var t = document.createElement('textarea'); t.value = code; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (x) {} document.body.removeChild(t); }
  });

  /* ---------- boot ---------- */
  Promise.all([getJSON('config.json'), getJSON('versions.json')]).then(function (a) {
    state.cfg = a[0]; state.versions = a[1];
    $('brand').href = state.cfg.siteUrl || 'https://cydira.com';
    $('dl').href = state.cfg.downloadsUrl || '#';
    initVersions(); route(); window.addEventListener('hashchange', route);
  }).catch(function (e) {
    $('view').innerHTML = '<article><h1>Documentation is not available yet</h1><p>Please check back soon.</p></article>';
    if (window.console) console.error(e);
  });
})();
