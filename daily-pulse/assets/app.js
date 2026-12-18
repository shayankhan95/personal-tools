/* Daily Pulse front-end. Vanilla JS, no build step. */
(() => {
  'use strict';

  const KEYS = { topics: 'pulse.topics', saved: 'pulse.saved', read: 'pulse.read', theme: 'pulse.theme' };
  const DEFAULT_TOPICS = ['world', 'tech', 'ai', 'movies', 'trends', 'fashion'];
  const BRIEF_PER_TOPIC = 3;
  const HOME_SECTION_ITEMS = 5;
  const REFRESH_AFTER_MS = 30 * 60 * 1000;

  const $ = (sel, el = document) => el.querySelector(sel);

  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v ? JSON.parse(v) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode / quota */ }
    },
  };

  const state = {
    edition: null,
    latest: null,
    day: 'latest',
    loadedAt: 0,
    topics: store.get(KEYS.topics, null),
    saved: store.get(KEYS.saved, {}),
    read: store.get(KEYS.read, {}),
    query: '',
    player: null,
    playerPaused: false,
  };

  // Forget read markers older than three weeks.
  (() => {
    const cutoff = Date.now() - 21 * 86400000;
    for (const id of Object.keys(state.read)) if (state.read[id] < cutoff) delete state.read[id];
    store.set(KEYS.read, state.read);
  })();

  // ---------- helpers ----------

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '#');
  const icon = (name, cls) => `<svg class="i${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return '';
    const m = Math.round(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.round(h / 24);
    return d + 'd ago';
  }

  function formatDay(dateStr, opts) {
    const d = new Date(dateStr + 'T12:00:00Z');
    return d.toLocaleDateString(undefined, opts || { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function greeting() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Morning briefing';
    if (h >= 12 && h < 17) return 'Afternoon briefing';
    return 'Evening briefing';
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // ---------- data ----------

  let loadChain = Promise.resolve();
  function loadScriptData(src) {
    // Data files call window.__pulseReceive(...); this works on file:// and http(s) alike.
    const run = () => new Promise((resolve, reject) => {
      let received = null;
      window.__pulseReceive = (data) => { received = data; };
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => { s.remove(); received ? resolve(received) : reject(new Error('Empty data file')); };
      s.onerror = () => { s.remove(); reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
    const p = loadChain.then(run, run);
    loadChain = p.catch(() => {});
    return p;
  }

  const editionCache = {};
  async function loadEdition(day, { fresh = false } = {}) {
    if (day === 'latest') {
      const bucket = fresh ? Date.now() : Math.floor(Date.now() / 300000);
      const data = await loadScriptData('data/latest.js?v=' + bucket);
      state.latest = data;
      state.loadedAt = Date.now();
      return data;
    }
    if (!editionCache[day]) editionCache[day] = await loadScriptData('data/archive/' + encodeURIComponent(day) + '.js');
    return editionCache[day];
  }

  function categories() {
    return state.edition ? state.edition.categories : [];
  }

  function selectedCategories() {
    const topics = state.topics || DEFAULT_TOPICS;
    return categories().filter((c) => topics.includes(c.id) && c.items.length);
  }

  function findCategory(id) {
    return categories().find((c) => c.id === id);
  }

  function isRead(item) { return !!state.read[item.id]; }
  function isSaved(item) { return !!state.saved[item.id]; }

  function markRead(item) {
    if (state.read[item.id]) return;
    state.read[item.id] = Date.now();
    store.set(KEYS.read, state.read);
  }

  function toggleSave(item, cat) {
    if (state.saved[item.id]) {
      delete state.saved[item.id];
      toast('Removed from saved');
    } else {
      state.saved[item.id] = Object.assign({}, item, {
        cat: cat ? { id: cat.id, name: cat.name } : item.cat,
        savedAt: Date.now(),
      });
      toast('Saved for later');
    }
    store.set(KEYS.saved, state.saved);
    return isSaved(item);
  }

  async function share(item) {
    const data = { title: item.title, text: item.summary || item.title, url: item.url };
    if (navigator.share) {
      try { await navigator.share(data); } catch (e) { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(item.title + ' — ' + item.url);
      toast('Link copied');
    } catch (e) {
      window.prompt('Copy this link', item.url);
    }
  }

  // ---------- routing ----------

  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [name, arg] = h.split('/');
    if (name === 'c' && arg) return { name: 'category', id: decodeURIComponent(arg) };
    if (name === 'saved') return { name: 'saved' };
    return { name: 'home' };
  }

  // ---------- shared fragments ----------

  function img(item) {
    return `<img src="${esc(safeUrl(item.image))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback>`;
  }

  function playAttrs(cat, index) {
    return `data-action="play" data-cat="${esc(cat.id)}" data-index="${index}"`;
  }

  function metaLine(item, opts = {}) {
    const parts = [`<span class="src">${esc(item.source)}</span>`];
    const t = timeAgo(item.publishedAt);
    if (t) parts.push(`<time datetime="${esc(item.publishedAt)}">${t}</time>`);
    if (opts.sources && item.also && item.also.length) {
      parts.push(`<span class="more-src" title="Also reported by ${esc(item.also.map((a) => a.source).join(', '))}">+${plural(item.also.length, 'source')}</span>`);
    }
    if (opts.read && isRead(item)) parts.push('<span class="read-label">Read</span>');
    return parts.join('<span class="sep" aria-hidden="true">·</span>');
  }

  function alsoLine(item, cls) {
    if (!item.also || !item.also.length) return '';
    const links = item.also.map((a) => `<a href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener" title="${esc(a.title || '')}">${esc(a.source)}</a>`);
    return `<p class="${cls || 'also'}"><span>Also reported by</span> ${links.join(', ')}</p>`;
  }

  function trendBadge(item, tag = 'p') {
    if (!item.trend) return '';
    const traffic = item.trend.trafficLabel ? ` <span class="sep" aria-hidden="true">·</span> ${esc(item.trend.trafficLabel)} searches` : '';
    return `<${tag} class="trend">${icon('trending-up')}<span>Search spike: <b>${esc(item.trend.query)}</b>${traffic}</span></${tag}>`;
  }

  function saveButton(item, variant) {
    const on = isSaved(item);
    if (variant === 'icon') {
      return `<button type="button" class="icon-btn" data-action="save" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save story'}" title="${on ? 'Saved' : 'Save'}">${icon(on ? 'bookmark-check' : 'bookmark')}</button>`;
    }
    return `<button type="button" class="btn small" data-action="save" aria-pressed="${on}">${saveLabel(on)}</button>`;
  }

  function saveLabel(on) {
    return `${icon(on ? 'bookmark-check' : 'bookmark')}<span>${on ? 'Saved' : 'Save'}</span>`;
  }

  function setSaveButton(el, on) {
    el.setAttribute('aria-pressed', on);
    if (el.classList.contains('icon-btn') || el.classList.contains('p-btn')) {
      el.innerHTML = icon(on ? 'bookmark-check' : 'bookmark');
      el.setAttribute('aria-label', on ? 'Remove from saved' : 'Save story');
      el.title = on ? 'Saved' : 'Save';
    } else {
      el.innerHTML = saveLabel(on);
    }
  }

  // ---------- navigation ----------

  function renderTabs() {
    const r = route();
    const here = (cond) => (cond && !state.query ? ' class="tab active" aria-current="page"' : ' class="tab"');
    const tabs = [`<a href="#/"${here(r.name === 'home')}>Top stories</a>`];
    for (const c of selectedCategories()) {
      tabs.push(`<a href="#/c/${esc(c.id)}"${here(r.name === 'category' && r.id === c.id)}>${esc(c.name)}</a>`);
    }
    const savedN = Object.keys(state.saved).length;
    tabs.push('<span class="tab-sep" aria-hidden="true"></span>');
    tabs.push(`<a href="#/saved"${here(r.name === 'saved')}>Saved${savedN ? ` <span class="tab-count">${savedN}</span>` : ''}</a>`);
    tabs.push(`<button type="button" class="tab tab-edit" data-action="topics">${icon('sliders')}Edit topics</button>`);
    const el = $('#tabs');
    el.innerHTML = `<div class="sections-track">${tabs.join('')}</div>`;
    const active = $('.tab.active', el);
    if (active) {
      // Centre the current section without scrolling the page itself.
      const track = active.parentElement;
      requestAnimationFrame(() => {
        track.scrollLeft = Math.max(0, active.offsetLeft - (track.clientWidth - active.offsetWidth) / 2);
      });
    }

    for (const a of document.querySelectorAll('.bottom-nav [data-nav]')) {
      a.classList.toggle('active', a.dataset.nav === r.name || (a.dataset.nav === 'home' && r.name === 'category'));
    }
  }

  function renderDayPicker() {
    const sel = $('#day-select');
    const latest = state.latest;
    if (!latest) { sel.parentElement.hidden = true; return; }
    const days = (latest.days || []).filter((d) => d !== latest.date);
    const yesterday = new Date(new Date(latest.date + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
    const opts = [`<option value="latest">Today, ${esc(formatDay(latest.date, { day: 'numeric', month: 'short' }))}</option>`];
    for (const d of days) {
      const label = d === yesterday ? 'Yesterday' : formatDay(d, { weekday: 'short', day: 'numeric', month: 'short' });
      opts.push(`<option value="${esc(d)}">${esc(label)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = state.day;
    sel.parentElement.hidden = days.length === 0;
  }

  // ---------- home ----------

  /** The most widely reported lead story among the reader's topics; ties go to topic order. */
  function pickTopStory(cats) {
    let best = null;
    for (const c of cats) {
      const item = c.items[0];
      const n = (item.also || []).length;
      if (!best || n > best.n) best = { item, cat: c, index: 0, n };
    }
    return best;
  }

  function leadStory(entry, opts) {
    const { item, cat, index } = entry;
    const read = isRead(item);
    return `
      <article class="lead${item.image ? '' : ' noimg'}${read ? ' is-read' : ''}" data-id="${esc(item.id)}" data-media-host>
        ${item.image ? `<figure class="lead-fig fig" ${playAttrs(cat, index)}>${img(item)}</figure>` : ''}
        <div class="lead-type" aria-hidden="true">
          <span class="lt-num">${index + 1}</span>
          <span class="lt-src">${esc(item.source)}</span>
          <span class="lt-cat">${esc(cat.name)}</span>
        </div>
        <div class="lead-text">
          <p class="kicker accent">${opts.kicker}</p>
          <h2 class="lead-title"><button type="button" class="hl" ${playAttrs(cat, index)}>${esc(item.title)}</button></h2>
          ${trendBadge(item)}
          ${item.summary ? `<p class="lead-dek">${esc(item.summary)}</p>` : ''}
          <p class="meta">${metaLine(item, { read: true })}</p>
          ${alsoLine(item)}
          <div class="lead-actions">
            <button type="button" class="btn primary" ${playAttrs(cat, index)}>${icon('play', 'fill')}Play story</button>
            <a class="btn btn-read" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener" data-action="open-link" title="Read at ${esc(item.source)}"><span class="lbl">Read at ${esc(item.source)}</span>${icon('arrow-up-right')}</a>
            ${saveButton(item, 'icon')}
            <button type="button" class="icon-btn" data-action="share" aria-label="Share story" title="Share">${icon('share')}</button>
          </div>
        </div>
      </article>`;
  }

  function storyRail(cats) {
    const tiles = cats.map((c) => {
      const readN = c.items.filter(isRead).length;
      const unread = c.items.length - readN;
      const start = Math.max(0, c.items.findIndex((it) => !isRead(it)));
      const cover = c.items.find((it) => it.image);
      const segs = c.items.map((it) => `<i${isRead(it) ? ' class="on"' : ''}></i>`).join('');
      return `
        <button type="button" class="tile${cover ? '' : ' noimg'}${unread ? '' : ' is-read'}" ${playAttrs(c, start)} data-media-host
          aria-label="${esc(c.name)}: play ${plural(c.items.length, 'story', 'stories')}, ${unread ? unread + ' unread' : 'all read'}">
          ${cover ? img(cover) : ''}
          <span class="tile-type" aria-hidden="true">${esc(c.items[0].title)}</span>
          <span class="tile-bars" aria-hidden="true">${segs}</span>
          <span class="tile-label" aria-hidden="true"><b>${esc(c.name)}</b><span>${unread ? `${unread} unread` : 'All read'}</span></span>
        </button>`;
    }).join('');
    return `<section class="rail" aria-label="Stories by topic"><div class="rail-track">${tiles}</div></section>`;
  }

  function sectionLead(entry, cat) {
    const { item, index } = entry;
    return `
      <article class="s-lead${item.image ? '' : ' noimg'}${isRead(item) ? ' is-read' : ''}" data-id="${esc(item.id)}" data-media-host>
        ${item.image ? `<figure class="s-fig fig" ${playAttrs(cat, index)}>${img(item)}</figure>` : ''}
        <div class="s-text">
          <span class="num">${index + 1}</span>
          <h3 class="s-title"><button type="button" class="hl" ${playAttrs(cat, index)}>${esc(item.title)}</button></h3>
          ${trendBadge(item)}
          ${item.summary ? `<p class="s-dek">${esc(item.summary)}</p>` : ''}
          <p class="meta">${metaLine(item, { sources: true, read: true })}</p>
        </div>
      </article>`;
  }

  function headlineItem(entry, cat) {
    const { item, index } = entry;
    return `
      <li class="hl-item${isRead(item) ? ' is-read' : ''}" data-id="${esc(item.id)}">
        <span class="num">${index + 1}</span>
        <div class="hl-body">
          <h3 class="hl-title"><button type="button" class="hl" ${playAttrs(cat, index)}>${esc(item.title)}</button></h3>
          <p class="meta">${metaLine(item, { sources: true, read: true })}</p>
        </div>
      </li>`;
  }

  function homeSection(cat, skipId) {
    const entries = cat.items.map((item, index) => ({ item, index })).filter((e) => e.item.id !== skipId).slice(0, HOME_SECTION_ITEMS);
    if (!entries.length) return '';
    const [first, ...rest] = entries;
    const readN = cat.items.filter(isRead).length;
    return `
      <section class="section" aria-labelledby="sec-${esc(cat.id)}">
        <header class="section-head">
          <h2 id="sec-${esc(cat.id)}"><a href="#/c/${esc(cat.id)}">${esc(cat.name)}</a></h2>
          <span class="section-meta">${readN} of ${cat.items.length} read</span>
          <span class="spacer"></span>
          <button type="button" class="link-btn" ${playAttrs(cat, 0)} aria-label="Play all ${esc(cat.name)} stories">${icon('circle-play')}<span>Play</span></button>
          <a class="link-btn" href="#/c/${esc(cat.id)}" aria-label="See all ${cat.items.length} ${esc(cat.name)} stories"><span>All ${cat.items.length}</span>${icon('arrow-right')}</a>
        </header>
        <div class="section-grid${rest.length ? '' : ' single'}">
          ${sectionLead(first, cat)}
          ${rest.length ? `<ol class="headlines">${rest.map((e) => headlineItem(e, cat)).join('')}</ol>` : ''}
        </div>
      </section>`;
  }

  function renderHome() {
    const cats = selectedCategories();
    const ed = state.edition;
    const total = cats.reduce((n, c) => n + c.items.length, 0);
    const done = cats.reduce((n, c) => n + c.items.filter(isRead).length, 0);
    const isLatest = state.day === 'latest';
    const minutes = Math.max(1, Math.round(cats.length * BRIEF_PER_TOPIC * 0.25));

    const head = `
      <section class="home-head">
        <div class="home-head-text">
          <p class="kicker">${isLatest ? 'Today' : 'Archive edition'}<span class="sep" aria-hidden="true">·</span>${esc(formatDay(ed.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p>
          <h1>${isLatest ? greeting() : 'From the archive'}</h1>
          <p class="home-meta">${plural(total, 'story', 'stories')} across ${plural(cats.length, 'topic')}${isLatest && ed.generatedAt ? `<span class="sep" aria-hidden="true">·</span>Updated ${esc(timeAgo(ed.generatedAt))}` : ''}${done ? `<span class="sep" aria-hidden="true">·</span>${done} read` : ''}<span class="method"><span class="sep" aria-hidden="true">·</span>Ranked by recency, prominence and breadth of coverage</span></p>
        </div>
        ${cats.length ? `
        <div class="home-head-cta">
          <button type="button" class="btn primary big" data-action="brief">${icon('play', 'fill')}Brief me<span class="cta-time">${minutes} min</span></button>
          <span class="muted small">Top ${BRIEF_PER_TOPIC} from each topic</span>
        </div>` : ''}
      </section>`;

    if (!cats.length) {
      return head + `<div class="empty"><h2>No stories for your topics in this edition</h2><p class="muted">Try adding a few more topics.</p><button type="button" class="btn primary" data-action="topics">Choose topics</button></div>`;
    }

    const top = pickTopStory(cats);
    const kicker = `Top story<span class="sep" aria-hidden="true">·</span><a href="#/c/${esc(top.cat.id)}">${esc(top.cat.name)}</a>`;
    return head + storyRail(cats) + leadStory(top, { kicker }) +
      cats.map((c) => homeSection(c, c.id === top.cat.id ? top.item.id : null)).join('');
  }

  // ---------- lists ----------

  function listItem(item, cat, rank, opts = {}) {
    const read = isRead(item);
    return `
      <li class="item${read ? ' is-read' : ''}" data-id="${esc(item.id)}">
        <button type="button" class="item-main" data-action="toggle" aria-expanded="false">
          ${rank ? `<span class="num">${rank}</span>` : ''}
          <span class="item-text">
            ${opts.showCat && cat ? `<span class="kicker accent">${esc(cat.name)}</span>` : ''}
            <span class="item-title">${esc(item.title)}</span>
            ${trendBadge(item, 'span')}
            ${item.summary ? `<span class="item-summary">${esc(item.summary)}</span>` : ''}
            <span class="meta">${metaLine(item, { sources: true, read: true })}</span>
          </span>
          ${item.image ? `<span class="thumb fig">${img(item)}</span>` : ''}
        </button>
        <div class="item-more" hidden>
          ${item.more ? `<p class="more-text">${esc(item.more)}</p>` : ''}
          ${alsoLine(item)}
          <div class="actions">
            <a class="btn small primary" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener" data-action="open-link">Read at ${esc(item.source)}${icon('arrow-up-right')}</a>
            ${saveButton(item)}
            <button type="button" class="btn small" data-action="share">${icon('share')}<span>Share</span></button>
            ${opts.playable ? `<button type="button" class="btn small" ${playAttrs(cat, rank - 1)}>${icon('play', 'fill')}<span>Story view</span></button>` : ''}
          </div>
        </div>
      </li>`;
  }

  function renderCategory(id) {
    const c = findCategory(id);
    if (!c) {
      return `<div class="empty"><h2>That topic isn't in this edition</h2><a class="btn primary" href="#/">Back to top stories</a></div>`;
    }
    const n = c.items.length;
    const readN = c.items.filter(isRead).length;
    const pct = n ? Math.round((readN / n) * 100) : 0;
    const when = state.day === 'latest' ? 'Today' : esc(formatDay(state.edition.date, { weekday: 'long', day: 'numeric', month: 'long' }));
    const others = selectedCategories().filter((x) => x.id !== c.id);
    const [first, ...rest] = c.items;
    return `
      <header class="page-head">
        <p class="kicker">Top ${n}<span class="sep" aria-hidden="true">·</span>${when}</p>
        <h1>${esc(c.name)}</h1>
        <p class="dek">${esc(c.description)}</p>
        <div class="page-actions">
          <button type="button" class="btn primary" ${playAttrs(c, 0)}>${icon('play', 'fill')}Play all ${n} stories</button>
          <div class="progress">
            <span class="progress-track" aria-hidden="true"><i style="width:${pct}%"></i></span>
            <span class="muted small">${readN} of ${n} read</span>
          </div>
        </div>
      </header>
      <div class="cat-layout">
        <div class="cat-main">
          ${first ? leadStory({ item: first, cat: c, index: 0 }, { kicker: `No. 1<span class="sep" aria-hidden="true">·</span>${esc(c.name)}` }) : ''}
          <ol class="list">${rest.map((item, i) => listItem(item, c, i + 2, { playable: true })).join('')}</ol>
        </div>
        ${others.length ? `
        <aside class="cat-aside" aria-labelledby="aside-title">
          <h2 class="aside-title" id="aside-title">Elsewhere today</h2>
          <ul class="aside-list">
            ${others.map((x) => `<li><a href="#/c/${esc(x.id)}"><span class="kicker">${esc(x.name)}</span><span class="aside-hl">${esc(x.items[0].title)}</span></a></li>`).join('')}
          </ul>
        </aside>` : ''}
      </div>`;
  }

  function renderSaved() {
    const items = Object.values(state.saved).sort((a, b) => b.savedAt - a.savedAt);
    if (!items.length) {
      return `<div class="empty">${icon('bookmark', 'empty-icon')}<h2>Nothing saved yet</h2><p class="muted">Use the bookmark on any story to keep it here. Saved stories stay on this device after the daily edition changes.</p><a class="btn primary" href="#/">Browse today's stories</a></div>`;
    }
    return `<header class="page-head"><p class="kicker">On this device</p><h1>Saved stories</h1><p class="dek">${plural(items.length, 'story', 'stories')}, newest first.</p></header>
      <ol class="list list-wide">${items.map((it) => listItem(it, it.cat, 0, { showCat: true })).join('')}</ol>`;
  }

  function renderSearch(q) {
    const needle = q.toLowerCase();
    const results = [];
    for (const c of categories()) {
      for (const it of c.items) {
        const hay = (it.title + ' ' + it.summary + ' ' + it.source + ' ' + (it.trend ? it.trend.query : '')).toLowerCase();
        if (hay.includes(needle) && !results.some((r) => r.item.id === it.id)) results.push({ item: it, cat: c });
      }
    }
    if (!results.length) return `<div class="empty">${icon('search', 'empty-icon')}<h2>No matches for “${esc(q)}”</h2><p class="muted">Search covers every topic in this edition. Try another word.</p></div>`;
    return `<header class="page-head"><p class="kicker">Search</p><h1>“${esc(q)}”</h1><p class="dek">${plural(results.length, 'story', 'stories')} across all topics.</p></header>
      <ol class="list list-wide">${results.map((r) => listItem(r.item, r.cat, 0, { showCat: true })).join('')}</ol>`;
  }

  function render({ keepScroll = false } = {}) {
    const view = $('#view');
    renderTabs();
    if (!state.edition) return;
    const r = route();
    let html;
    if (state.query) html = renderSearch(state.query);
    else if (r.name === 'category') html = renderCategory(r.id);
    else if (r.name === 'saved') html = renderSaved();
    else html = renderHome();
    const y = window.scrollY;
    view.innerHTML = html;
    view.className = 'view-' + (state.query ? 'search' : r.name);
    if (keepScroll) window.scrollTo(0, y);
  }

  function renderError(err) {
    const local = location.protocol === 'file:';
    $('#view').innerHTML = `
      <div class="empty">
        ${icon('circle-alert', 'empty-icon')}
        <h2>Couldn't load the news</h2>
        <p class="muted">${navigator.onLine === false ? "You're offline and there's no saved copy yet." : local ? 'No data yet. Run <code>node scripts/fetch-news.js</code> or the GitHub workflow to generate it.' : esc(err.message)}</p>
        <button type="button" class="btn primary" data-action="retry">Try again</button>
      </div>`;
  }

  // ---------- item lookup from DOM ----------

  function itemFromEl(el) {
    const host = el.closest('[data-id]');
    if (!host) return null;
    const id = host.dataset.id;
    for (const c of categories()) {
      const it = c.items.find((x) => x.id === id);
      if (it) return { item: it, cat: c };
    }
    const s = state.saved[id];
    return s ? { item: s, cat: s.cat } : null;
  }

  // ---------- story player ----------

  const holds = new Set();

  function storySeconds(item) {
    const words = (item.title + ' ' + (item.summary || '')).split(/\s+/).length;
    return Math.round(Math.min(20, Math.max(7, 3 + words * 0.3)));
  }

  function syncPause() {
    const p = state.player;
    const paused = !!p && (state.playerPaused || holds.size > 0);
    const player = $('#player');
    player.classList.toggle('is-paused', paused);
    const btn = $('#player-pause');
    btn.setAttribute('aria-pressed', state.playerPaused);
    btn.setAttribute('aria-label', state.playerPaused ? 'Resume stories' : 'Pause stories');
    btn.title = state.playerPaused ? 'Resume (P)' : 'Pause (P)';
  }

  function setPaused(on) {
    state.playerPaused = on;
    syncPause();
  }

  function openPlayer(queue, index) {
    if (!queue.length) return;
    const wasOpen = !!state.player;
    state.player = { queue, i: Math.max(0, Math.min(index, queue.length)), dir: 0 };
    holds.clear();
    // Each new viewing session starts playing; pausing only lasts within a session.
    if (!wasOpen) state.playerPaused = false;
    const p = $('#player');
    p.hidden = false;
    document.body.classList.add('no-scroll');
    if (!wasOpen) history.pushState({ player: true }, '');
    renderPlayer();
    $('#player-close').focus({ preventScroll: true });
  }

  function closePlayer(fromHistory) {
    if (!state.player) return;
    state.player = null;
    holds.clear();
    $('#player').hidden = true;
    $('#player-media').innerHTML = '';
    document.body.classList.remove('no-scroll');
    if (!fromHistory && history.state && history.state.player) history.back();
    render({ keepScroll: true });
  }

  function playerStep(delta) {
    const p = state.player;
    if (!p) return;
    const next = p.i + delta;
    if (next < 0) { p.i = 0; return bump(); }
    if (next > p.queue.length) return closePlayer();
    p.dir = delta;
    p.i = next;
    renderPlayer();
  }

  function bump() {
    const stage = $('#player-stage');
    stage.classList.remove('bump');
    void stage.offsetWidth;
    stage.classList.add('bump');
  }

  function usePhotoLayout(on) {
    const frame = $('#player-frame');
    frame.classList.toggle('has-photo', on);
    frame.classList.toggle('no-photo', !on);
  }

  function renderPlayer() {
    const p = state.player;
    const stage = $('#player-stage');
    const actions = $('#player-actions');
    const media = $('#player-media');
    const frame = $('#player-frame');
    const done = p.i >= p.queue.length;
    const entry = done ? p.queue[p.queue.length - 1] : p.queue[p.i];
    const cat = entry.cat;

    // Progress segments for the current topic only; overall position in the header.
    const group = p.queue.map((q, idx) => ({ q, idx })).filter((x) => x.q.cat.id === cat.id);
    $('#player-bars').innerHTML = group.map((x) => {
      if (x.idx < p.i || done) return '<span class="done"><i></i></span>';
      if (x.idx === p.i) return `<span class="now" style="--dur:${storySeconds(x.q.item)}s"><i></i></span>`;
      return '<span><i></i></span>';
    }).join('');
    $('#player-cat').textContent = cat.name;
    $('#player-count').textContent = done ? 'Complete' : `${p.i + 1} of ${p.queue.length}`;
    $('#player-prev').disabled = p.i === 0;
    frame.classList.toggle('is-end', done);

    if (done) {
      const cats = selectedCategories();
      const nextCat = cats[cats.findIndex((c) => c.id === cat.id) + 1];
      const multi = new Set(p.queue.map((q) => q.cat.id)).size > 1;
      media.innerHTML = '';
      usePhotoLayout(false);
      stage.innerHTML = `
        <article class="story end">
          <div class="story-spacer" aria-hidden="true"></div>
          <div class="story-body">
            <svg class="d-mark end-mark" aria-hidden="true"><use href="#dp-d"/></svg>
            <p class="story-kicker">${multi ? 'Your briefing' : esc(cat.name)}</p>
            <h2 class="story-title">You're up to date</h2>
            <p class="story-summary">${plural(p.queue.length, 'story', 'stories')} ${multi ? 'across your topics' : 'in ' + esc(cat.name)}.</p>
          </div>
        </article>`;
      actions.innerHTML = `
        ${!multi && nextCat ? `<button type="button" class="pa-read" data-paction="next-cat" data-cat="${esc(nextCat.id)}"><span>Next: ${esc(nextCat.name)}</span>${icon('arrow-right')}</button>` : ''}
        <button type="button" class="pa-text" data-paction="restart">${icon('rotate-ccw')}Replay</button>
        <button type="button" class="pa-text" data-paction="close">Close</button>`;
    } else {
      const { item, index } = entry;
      markRead(item);
      usePhotoLayout(!!item.image);
      media.innerHTML = item.image
        ? `<img src="${esc(safeUrl(item.image))}" alt="" decoding="async" referrerpolicy="no-referrer" data-player-img>`
        : '';
      const len = item.title.length;
      const size = len > 120 ? ' len-xl' : len > 75 ? ' len-l' : '';
      const t = timeAgo(item.publishedAt);
      stage.innerHTML = `
        <article class="story${size}" aria-labelledby="story-title">
          <div class="story-spacer" aria-hidden="true"></div>
          <div class="story-body">
            <p class="story-source"><span class="story-rank">No. ${index + 1}</span><span class="src">${esc(item.source)}</span>${t ? `<span class="sep" aria-hidden="true">·</span><time datetime="${esc(item.publishedAt)}">${t}</time>` : ''}</p>
            <h2 class="story-title" id="story-title">${esc(item.title)}</h2>
            ${trendBadge(item)}
            <p class="story-summary">${item.summary ? esc(item.summary) : `The full report is available from ${esc(item.source)}.`}</p>
            ${item.more ? `<details class="story-more"><summary>More context</summary><p>${esc(item.more)}</p></details>` : ''}
            ${alsoLine(item, 'story-also')}
          </div>
        </article>`;
      const saved = isSaved(item);
      actions.innerHTML = `
        <a class="pa-read" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener" data-paction="open"><span>Read at ${esc(item.source)}</span>${icon('arrow-up-right')}</a>
        <button type="button" class="p-btn" data-paction="save" aria-pressed="${saved}" aria-label="${saved ? 'Remove from saved' : 'Save story'}" title="${saved ? 'Saved' : 'Save'}">${icon(saved ? 'bookmark-check' : 'bookmark')}</button>
        <button type="button" class="p-btn" data-paction="share" aria-label="Share story" title="Share">${icon('share')}</button>`;

      const next = p.queue[p.i + 1];
      if (next && next.item.image) { const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.src = safeUrl(next.item.image); }
    }

    for (const el of [stage, media]) {
      el.classList.remove('from-left', 'from-right');
      if (p.dir) {
        void el.offsetWidth;
        el.classList.add(p.dir > 0 ? 'from-right' : 'from-left');
      }
    }
    stage.scrollTop = 0;
    syncPause();
  }

  function queueForCategory(catId) {
    const c = findCategory(catId);
    return c ? c.items.map((item, index) => ({ item, index, cat: c })) : [];
  }

  function briefingQueue() {
    const q = [];
    const seen = new Set();
    for (const c of selectedCategories()) {
      c.items.slice(0, BRIEF_PER_TOPIC).forEach((item, index) => {
        // The same report can lead two topics (e.g. Business and World); brief it once.
        const key = item.title.toLowerCase();
        if (seen.has(item.id) || seen.has(key)) return;
        seen.add(item.id);
        seen.add(key);
        q.push({ item, index, cat: c });
      });
    }
    return q;
  }

  function setupPlayer() {
    const player = $('#player');
    const stage = $('#player-stage');
    $('#player-close').addEventListener('click', () => closePlayer());
    $('#player-prev').addEventListener('click', () => playerStep(-1));
    $('#player-next').addEventListener('click', () => playerStep(1));
    $('#player-pause').addEventListener('click', () => setPaused(!state.playerPaused));

    // The current progress segment drives auto-advance; pausing simply pauses its animation.
    $('#player-bars').addEventListener('animationend', (e) => {
      if (state.player && e.target.parentElement && e.target.parentElement.classList.contains('now')) playerStep(1);
    });

    $('#player-media').addEventListener('error', (e) => {
      if (e.target.tagName === 'IMG') { e.target.remove(); usePhotoLayout(false); }
    }, true);

    stage.addEventListener('toggle', (e) => {
      if (e.target.matches('details') && e.target.open) setPaused(true);
    }, true);

    let suppressClick = false;
    player.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-paction]');
      if (btn) {
        const p = state.player;
        const entry = p && p.queue[p.i];
        const action = btn.dataset.paction;
        if (action === 'save' && entry) setSaveButton(btn, toggleSave(entry.item, entry.cat));
        else if (action === 'share' && entry) share(entry.item);
        else if (action === 'restart') { p.i = 0; p.dir = -1; renderPlayer(); }
        else if (action === 'close') closePlayer();
        else if (action === 'next-cat') {
          location.hash = '#/c/' + btn.dataset.cat;
          openPlayer(queueForCategory(btn.dataset.cat), 0);
        }
        return;
      }
      if (suppressClick) { suppressClick = false; return; }
      // Tap the left/right edge of a story to move between stories.
      if (e.target.closest('a, button, details, .story-also')) return;
      if (!stage.contains(e.target)) return;
      const rect = stage.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      if (x < 0.22) playerStep(-1);
      else if (x > 0.78) playerStep(1);
    });

    // Press and hold the story to pause, as in other story players.
    let holdTimer = 0;
    stage.addEventListener('pointerdown', (e) => {
      suppressClick = false;
      if (e.button !== 0 || e.target.closest('a, button, details')) return;
      holdTimer = setTimeout(() => { holds.add('press'); syncPause(); }, 220);
    });
    const release = () => {
      clearTimeout(holdTimer);
      if (holds.delete('press')) { suppressClick = true; syncPause(); }
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('pointerleave', release);

    let sx = 0, sy = 0, tracking = false;
    player.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    player.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) playerStep(dx < 0 ? 1 : -1);
      else if (dy > 120 && Math.abs(dy) > Math.abs(dx) * 2 && stage.scrollTop <= 0) closePlayer();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!state.player || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest('button, a, summary'))) { e.preventDefault(); playerStep(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); playerStep(-1); }
      else if (e.key === 'Escape') { e.preventDefault(); closePlayer(); }
      else if (key === 'p' || key === 'k') { e.preventDefault(); setPaused(!state.playerPaused); }
      else if (key === 's') { const b = $('[data-paction="save"]', player); if (b) b.click(); }
      else if (key === 'o') { const a = $('[data-paction="open"]', player); if (a) a.click(); }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') holds.add('hidden');
      else holds.delete('hidden');
      if (state.player) syncPause();
    });

    window.addEventListener('popstate', () => { if (state.player) closePlayer(true); });
  }

  // ---------- topics dialog ----------

  function openTopics() {
    const dlg = $('#topics-dialog');
    const chosen = new Set(state.topics || DEFAULT_TOPICS);
    $('#topic-grid').innerHTML = categories().map((c) => `
      <button type="button" class="topic" data-topic="${esc(c.id)}" aria-pressed="${chosen.has(c.id)}">
        <span class="topic-box" aria-hidden="true">${icon('check')}</span>
        <span class="topic-text">
          <span class="topic-name">${esc(c.name)}</span>
          <span class="topic-desc">${esc(c.description)}</span>
        </span>
      </button>`).join('');
    updateTopicCount();
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function updateTopicCount() {
    const n = document.querySelectorAll('#topic-grid [aria-pressed="true"]').length;
    const total = document.querySelectorAll('#topic-grid .topic').length;
    $('#topics-count').textContent = n ? `${n} selected · up to ${n * 10} stories a day` : 'Choose at least one topic';
    $('#topics-save').disabled = n === 0;
    $('#topics-all').textContent = n === total ? 'Clear all' : 'Select all';
  }

  function setupTopics() {
    const dlg = $('#topics-dialog');
    $('#topic-grid').addEventListener('click', (e) => {
      const b = e.target.closest('.topic');
      if (!b) return;
      b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
      updateTopicCount();
    });
    $('#topics-all').addEventListener('click', () => {
      const all = document.querySelectorAll('#topic-grid .topic');
      const allOn = [...all].every((b) => b.getAttribute('aria-pressed') === 'true');
      all.forEach((b) => b.setAttribute('aria-pressed', !allOn));
      updateTopicCount();
    });
    dlg.addEventListener('close', () => {
      if (dlg.returnValue === 'save') {
        const ids = [...document.querySelectorAll('#topic-grid [aria-pressed="true"]')].map((b) => b.dataset.topic);
        if (ids.length) {
          state.topics = ids;
          store.set(KEYS.topics, ids);
          toast(`Following ${plural(ids.length, 'topic')}`);
        }
      } else if (!state.topics) {
        state.topics = DEFAULT_TOPICS.slice();
        store.set(KEYS.topics, state.topics);
      }
      dlg.returnValue = '';
      const r = route();
      if (r.name === 'category' && !selectedCategories().some((c) => c.id === r.id)) location.hash = '#/';
      render();
    });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
  }

  // ---------- theme ----------

  function syncThemeColor() {
    const forced = document.documentElement.dataset.theme;
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
      const dark = forced ? forced === 'dark' : /dark/.test(m.media);
      m.content = dark ? '#0B0B0C' : '#FAFAF8';
    }
  }

  // ---------- global events ----------

  function setupEvents() {
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action], [data-nav]');
      if (!el || el.closest('#player')) return;
      const action = el.dataset.action || el.dataset.nav;
      if (action === 'topics') { e.preventDefault(); openTopics(); }
      else if (action === 'brief' || (action === 'play' && el.dataset.nav)) { openPlayer(briefingQueue(), 0); }
      else if (action === 'play') { e.stopPropagation(); openPlayer(queueForCategory(el.dataset.cat), parseInt(el.dataset.index, 10) || 0); }
      else if (action === 'retry') init();
      else if (action === 'toggle') {
        const li = el.closest('.item');
        const more = $('.item-more', li);
        const open = el.getAttribute('aria-expanded') !== 'true';
        el.setAttribute('aria-expanded', open);
        li.classList.toggle('open', open);
        more.hidden = !open;
        if (open) {
          const found = itemFromEl(el);
          if (found && !isRead(found.item)) {
            markRead(found.item);
            li.classList.add('is-read');
          }
        }
      } else if (action === 'save') {
        const found = itemFromEl(el);
        if (!found) return;
        const on = toggleSave(found.item, found.cat);
        setSaveButton(el, on);
        if (!on && route().name === 'saved') render({ keepScroll: true });
        else renderTabs();
      } else if (action === 'share') {
        const found = itemFromEl(el);
        if (found) share(found.item);
      } else if (action === 'open-link') {
        const found = itemFromEl(el);
        if (found) markRead(found.item);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !state.player && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && !$('#topics-dialog').open) {
        e.preventDefault();
        $('.masthead').classList.add('search-open');
        $('#search-btn').setAttribute('aria-expanded', 'true');
        $('#search').focus();
      }
    });

    // Broken or hot-link-protected images fall back to the typographic layout.
    document.addEventListener('error', (e) => {
      const el = e.target;
      if (el.tagName !== 'IMG' || !el.hasAttribute('data-fallback')) return;
      const host = el.closest('[data-media-host]');
      const wrap = el.closest('.fig');
      (wrap || el).remove();
      if (host) host.classList.add('noimg');
    }, true);

    const search = $('#search');
    const masthead = $('.masthead');
    const searchBtn = $('#search-btn');
    const setSearchOpen = (open) => {
      masthead.classList.toggle('search-open', open);
      searchBtn.setAttribute('aria-expanded', open);
      if (open) search.focus();
    };
    searchBtn.addEventListener('click', () => {
      const open = !masthead.classList.contains('search-open');
      if (!open && state.query) { search.value = ''; state.query = ''; render(); }
      setSearchOpen(open);
    });
    let t;
    search.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.query = search.value.trim();
        render();
      }, 120);
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { search.value = ''; state.query = ''; render(); search.blur(); setSearchOpen(false); }
    });

    window.addEventListener('hashchange', () => {
      if (state.query) { state.query = ''; search.value = ''; }
      render();
      window.scrollTo(0, 0);
    });

    $('#day-select').addEventListener('change', async (e) => {
      const day = e.target.value;
      try {
        state.edition = await loadEdition(day);
        state.day = day;
        render();
        window.scrollTo(0, 0);
      } catch (err) {
        toast('Could not load that edition');
        e.target.value = state.day;
      }
    });

    $('#theme-btn').addEventListener('click', () => {
      const cur = document.documentElement.dataset.theme ||
        (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(KEYS.theme, next); } catch (err) { /* ignore */ }
      syncThemeColor();
    });
    $('#topics-btn').addEventListener('click', openTopics);

    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || state.day !== 'latest' || state.player) return;
      if (Date.now() - state.loadedAt < REFRESH_AFTER_MS) return;
      try {
        const prev = state.edition && state.edition.generatedAt;
        const data = await loadEdition('latest', { fresh: true });
        if (data.generatedAt !== prev) {
          state.edition = data;
          renderDayPicker();
          render({ keepScroll: true });
          toast('New stories have arrived');
        }
      } catch (err) { /* keep showing what we have */ }
    });
  }

  // ---------- boot ----------

  async function init() {
    $('#view').innerHTML = '<div class="loading"><span class="loading-bar" aria-hidden="true"></span><p>Loading today\'s edition</p></div>';
    try {
      state.edition = await loadEdition('latest');
      state.day = 'latest';
    } catch (err) {
      renderTabs();
      renderError(err);
      return;
    }
    renderDayPicker();
    render();
    if (!state.topics) openTopics();
  }

  syncThemeColor();
  setupEvents();
  setupPlayer();
  setupTopics();
  init();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
