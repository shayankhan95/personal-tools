/* Daily Pulse front-end. Vanilla JS, no build step. */
(() => {
  'use strict';

  const KEYS = { topics: 'pulse.topics', saved: 'pulse.saved', read: 'pulse.read', theme: 'pulse.theme' };
  const DEFAULT_TOPICS = ['world', 'tech', 'ai', 'movies', 'trends', 'fashion'];
  const BRIEF_PER_TOPIC = 3;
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
    if (h < 5) return 'Up late? 🌙';
    if (h < 12) return 'Good morning ☀️';
    if (h < 18) return 'Good afternoon 👋';
    return 'Good evening 🌆';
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
        cat: cat ? { id: cat.id, name: cat.name, emoji: cat.emoji, color: cat.color } : item.cat,
        savedAt: Date.now(),
      });
      toast('Saved for later 🔖');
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
      toast('Link copied 📋');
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

  // ---------- rendering ----------

  function media(item, cat, cls) {
    const img = item.image
      ? `<img src="${esc(safeUrl(item.image))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback>`
      : '';
    return `<div class="media ${cls || ''} ${item.image ? '' : 'noimg'}" data-emoji="${esc(cat ? cat.emoji : '📰')}">${img}</div>`;
  }

  function metaLine(item) {
    const parts = [`<span class="src">${esc(item.source)}</span>`];
    const t = timeAgo(item.publishedAt);
    if (t) parts.push(`<time datetime="${esc(item.publishedAt)}">${t}</time>`);
    return parts.join('<span class="dot">·</span>');
  }

  function trendBadge(item) {
    if (!item.trend) return '';
    const traffic = item.trend.trafficLabel ? ` · ${esc(item.trend.trafficLabel)} searches` : '';
    return `<div class="trend">🔥 <b>${esc(item.trend.query)}</b>${traffic}</div>`;
  }

  function summaryText(item) {
    return item.summary || `Tap through to read the full story from ${item.source}.`;
  }

  function renderTabs() {
    const r = route();
    const tabs = [`<a href="#/" class="tab ${r.name === 'home' && !state.query ? 'active' : ''}">✨ For you</a>`];
    for (const c of selectedCategories()) {
      const active = r.name === 'category' && r.id === c.id && !state.query;
      tabs.push(`<a href="#/c/${esc(c.id)}" class="tab ${active ? 'active' : ''}" style="--c:${esc(c.color)}">${esc(c.emoji)} ${esc(c.name)}</a>`);
    }
    tabs.push(`<a href="#/saved" class="tab ${r.name === 'saved' && !state.query ? 'active' : ''}">🔖 Saved</a>`);
    tabs.push(`<button type="button" class="tab add" data-action="topics">＋ Topics</button>`);
    const el = $('#tabs');
    el.innerHTML = tabs.join('');
    const active = $('.tab.active', el);
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });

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
    const opts = [`<option value="latest">Today · ${esc(formatDay(latest.date, { day: 'numeric', month: 'short' }))}</option>`];
    for (const d of days) {
      const label = d === yesterday ? 'Yesterday' : formatDay(d, { weekday: 'short', day: 'numeric', month: 'short' });
      opts.push(`<option value="${esc(d)}">${esc(label)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = state.day;
    sel.parentElement.hidden = days.length === 0;
  }

  function ring(done, total) {
    const pct = total ? done / total : 0;
    const r = 26;
    const c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 64 64" role="img" aria-label="${done} of ${total} read">
      <circle cx="32" cy="32" r="${r}" class="ring-bg"/>
      <circle cx="32" cy="32" r="${r}" class="ring-fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(1)}"/>
      <text x="32" y="37" text-anchor="middle">${Math.round(pct * 100)}%</text></svg>`;
  }

  function renderHome() {
    const cats = selectedCategories();
    const ed = state.edition;
    const total = cats.reduce((n, c) => n + c.items.length, 0);
    const done = cats.reduce((n, c) => n + c.items.filter(isRead).length, 0);
    const isLatest = state.day === 'latest';

    const hero = `
      <section class="hero">
        <div class="hero-text">
          <p class="eyebrow">${esc(formatDay(ed.date))} · ${isLatest ? 'updated ' + esc(timeAgo(ed.generatedAt)) : 'archive edition'}</p>
          <h1>${isLatest ? greeting() : 'Looking back 🗓️'}</h1>
          <p class="muted">${total} top stories across ${cats.length} topic${cats.length === 1 ? '' : 's'}. ${done ? `You've read ${done}.` : 'Tap any story for a quick summary.'}</p>
          <div class="hero-actions">
            <button type="button" class="btn primary big" data-action="brief">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>
              Brief me · ${Math.max(1, Math.round(cats.length * BRIEF_PER_TOPIC * 0.25))} min
            </button>
            <button type="button" class="btn ghost" data-action="topics">Edit topics</button>
          </div>
        </div>
        <div class="hero-ring">${ring(done, total)}<span class="muted small">read today</span></div>
      </section>`;

    if (!cats.length) {
      return hero + `<div class="empty"><p>No stories for your topics in this edition.</p><button class="btn primary" data-action="topics">Choose topics</button></div>`;
    }

    const rows = cats.map((c) => {
      const readN = c.items.filter(isRead).length;
      const cards = c.items.map((item, i) => `
        <article class="card ${isRead(item) ? 'is-read' : ''}" role="listitem" tabindex="0" data-action="play" data-cat="${esc(c.id)}" data-index="${i}" aria-label="${esc(item.title)}">
          <div class="card-top">${media(item, c, 'card-media')}<span class="rank">${i + 1}</span>${isRead(item) ? '<span class="read-tick" title="Read">✓</span>' : ''}</div>
          <div class="card-body">
            <div class="meta">${metaLine(item)}</div>
            <h3>${esc(item.title)}</h3>
            <p class="clamp-3">${esc(summaryText(item))}</p>
          </div>
        </article>`).join('');
      return `
        <section class="row" style="--c:${esc(c.color)}">
          <header class="row-head">
            <a class="row-title" href="#/c/${esc(c.id)}"><span class="emoji">${esc(c.emoji)}</span><h2>${esc(c.name)}</h2></a>
            <span class="pill">${readN}/${c.items.length} read</span>
            <span class="spacer"></span>
            <button type="button" class="btn small tint" data-action="play" data-cat="${esc(c.id)}" data-index="0" aria-label="Play ${esc(c.name)} stories">\u25B6\uFE0E Play</button>
            <span class="scroll-btns desktop-only">
              <button type="button" class="icon-btn small" data-action="scroll" data-dir="-1" aria-label="Scroll left"><svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
              <button type="button" class="icon-btn small" data-action="scroll" data-dir="1" aria-label="Scroll right"><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>
            </span>
            <a class="see-all" href="#/c/${esc(c.id)}">See all</a>
          </header>
          <div class="carousel" role="list">${cards}</div>
        </section>`;
    }).join('');

    return hero + rows;
  }

  function listItem(item, cat, rank, opts = {}) {
    const read = isRead(item);
    const saved = isSaved(item);
    const also = item.also && item.also.length
      ? `<div class="also"><span class="muted small">Also covered by</span>${item.also.map((a) => `<a href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener" title="${esc(a.title || '')}">${esc(a.source)}</a>`).join('')}</div>`
      : '';
    return `
      <li class="item ${read ? 'is-read' : ''}" data-id="${esc(item.id)}" style="--c:${esc(cat ? cat.color : 'var(--accent)')}">
        <button type="button" class="item-main" data-action="toggle" aria-expanded="false">
          ${rank ? `<span class="num">${rank}</span>` : ''}
          <span class="item-text">
            ${opts.showCat && cat ? `<span class="cat-tag">${esc(cat.emoji)} ${esc(cat.name)}</span>` : ''}
            <span class="meta">${metaLine(item)}${read ? '<span class="dot">·</span><span class="read-label">✓ read</span>' : ''}</span>
            <span class="item-title">${esc(item.title)}</span>
            ${trendBadge(item)}
            <span class="item-summary">${esc(summaryText(item))}</span>
          </span>
          ${item.image ? media(item, cat, 'thumb') : ''}
        </button>
        <div class="item-more" hidden>
          ${item.more ? `<p class="more-text">${esc(item.more)}</p>` : ''}
          ${also}
          <div class="actions">
            <a class="btn primary small" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener" data-action="open-link">Read full story \u2197\uFE0E</a>
            <button type="button" class="btn small ${saved ? 'on' : ''}" data-action="save">${saved ? '★ Saved' : '☆ Save'}</button>
            <button type="button" class="btn small" data-action="share">Share</button>
            ${opts.playable ? `<button type="button" class="btn small" data-action="play" data-cat="${esc(cat.id)}" data-index="${rank - 1}">\u25B6\uFE0E Story mode</button>` : ''}
          </div>
        </div>
      </li>`;
  }

  function renderCategory(id) {
    const c = findCategory(id);
    if (!c) {
      return `<div class="empty"><p>That topic isn't in this edition.</p><a class="btn primary" href="#/">Back to For you</a></div>`;
    }
    const readN = c.items.filter(isRead).length;
    const pct = c.items.length ? Math.round((readN / c.items.length) * 100) : 0;
    return `
      <section class="cat-hero" style="--c:${esc(c.color)}">
        <div class="cat-hero-main">
          <span class="emoji big">${esc(c.emoji)}</span>
          <div>
            <h1>${esc(c.name)}</h1>
            <p class="muted">${esc(c.description)} · Top ${c.items.length} ${state.day === 'latest' ? 'today' : 'on ' + esc(formatDay(state.edition.date, { day: 'numeric', month: 'short' }))}</p>
          </div>
        </div>
        <div class="cat-hero-actions">
          <button type="button" class="btn primary" data-action="play" data-cat="${esc(c.id)}" data-index="0">\u25B6\uFE0E Play all ${c.items.length}</button>
          <div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
          <span class="muted small">${readN} of ${c.items.length} read</span>
        </div>
      </section>
      <ol class="list">${c.items.map((item, i) => listItem(item, c, i + 1, { playable: true })).join('')}</ol>`;
  }

  function renderSaved() {
    const items = Object.values(state.saved).sort((a, b) => b.savedAt - a.savedAt);
    if (!items.length) {
      return `<div class="empty"><div class="empty-emoji">🔖</div><h2>Nothing saved yet</h2><p class="muted">Tap ☆ Save on any story to keep it here — even after the daily edition changes.</p><a class="btn primary" href="#/">Browse today's news</a></div>`;
    }
    return `<section class="page-head"><h1>🔖 Saved stories</h1><p class="muted">${items.length} saved on this device</p></section>
      <ol class="list">${items.map((it) => listItem(it, it.cat, 0, { showCat: true })).join('')}</ol>`;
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
    if (!results.length) return `<div class="empty"><div class="empty-emoji">🔎</div><h2>No matches for “${esc(q)}”</h2><p class="muted">Try another word — search covers every topic in this edition.</p></div>`;
    return `<section class="page-head"><h1>Results for “${esc(q)}”</h1><p class="muted">${results.length} stor${results.length === 1 ? 'y' : 'ies'} across all topics</p></section>
      <ol class="list">${results.map((r) => listItem(r.item, r.cat, 0, { showCat: true })).join('')}</ol>`;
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
        <div class="empty-emoji">📡</div>
        <h2>Couldn't load the news</h2>
        <p class="muted">${navigator.onLine === false ? "You're offline and there's no saved copy yet." : local ? 'No data yet — run <code>node scripts/fetch-news.js</code> or the GitHub workflow to generate it.' : esc(err.message)}</p>
        <button class="btn primary" data-action="retry">Try again</button>
      </div>`;
  }

  // ---------- item lookup from DOM ----------

  function itemFromEl(el) {
    const li = el.closest('[data-id]');
    if (!li) return null;
    const id = li.dataset.id;
    for (const c of categories()) {
      const it = c.items.find((x) => x.id === id);
      if (it) return { item: it, cat: c };
    }
    const s = state.saved[id];
    return s ? { item: s, cat: s.cat } : null;
  }

  // ---------- story player ----------

  function openPlayer(queue, index) {
    if (!queue.length) return;
    const wasOpen = !!state.player;
    state.player = { queue, i: Math.max(0, Math.min(index, queue.length)), dir: 0 };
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
    $('#player').hidden = true;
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

  function renderPlayer() {
    const p = state.player;
    const stage = $('#player-stage');
    const done = p.i >= p.queue.length;
    const entry = done ? p.queue[p.queue.length - 1] : p.queue[p.i];
    const cat = entry.cat;
    $('#player').style.setProperty('--c', cat.color);

    // Progress segments for the current topic only; overall position in the header.
    const group = p.queue.map((q, idx) => ({ q, idx })).filter((x) => x.q.cat.id === cat.id);
    $('#player-bars').innerHTML = group.map((x) =>
      `<span class="${x.idx < p.i || done ? 'done' : x.idx === p.i ? 'now' : ''}"></span>`).join('');
    $('#player-cat').innerHTML = `${esc(cat.emoji)} ${esc(cat.name)}`;
    $('#player-count').textContent = done ? 'Done' : `${p.i + 1} / ${p.queue.length}`;
    $('#player-prev').disabled = p.i === 0;

    const bg = $('.player-bg');
    if (done) {
      const cats = selectedCategories();
      const nextCat = cats[cats.findIndex((c) => c.id === cat.id) + 1];
      const multi = new Set(p.queue.map((q) => q.cat.id)).size > 1;
      bg.style.backgroundImage = '';
      stage.innerHTML = `
        <article class="story end">
          <div class="end-emoji">🎉</div>
          <h2>You're all caught up!</h2>
          <p>${p.queue.length} stor${p.queue.length === 1 ? 'y' : 'ies'} ${multi ? 'across your topics' : 'in ' + esc(cat.name)}. Nice work.</p>
          <div class="story-actions">
            ${!multi && nextCat ? `<button type="button" class="btn primary" data-paction="next-cat" data-cat="${esc(nextCat.id)}">Next: ${esc(nextCat.emoji)} ${esc(nextCat.name)} →</button>` : ''}
            <button type="button" class="btn" data-paction="restart">↺ Replay</button>
            <button type="button" class="btn" data-paction="close">Done</button>
          </div>
        </article>`;
    } else {
      const { item, index } = entry;
      markRead(item);
      bg.style.backgroundImage = item.image ? `url("${safeUrl(item.image).replace(/"/g, '%22')}")` : '';
      const saved = isSaved(item);
      const also = item.also && item.also.length
        ? `<div class="also"><span class="small">Also covered by</span>${item.also.map((a) => `<a href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener">${esc(a.source)}</a>`).join('')}</div>`
        : '';
      stage.innerHTML = `
        <article class="story">
          ${media(item, cat, 'story-media')}
          <div class="story-body">
            <div class="meta"><span class="rank-chip">#${index + 1}</span>${metaLine(item)}</div>
            ${trendBadge(item)}
            <h2>${esc(item.title)}</h2>
            <p class="story-summary">${esc(summaryText(item))}</p>
            ${item.more ? `<details class="story-more"><summary>More context</summary><p>${esc(item.more)}</p></details>` : ''}
            ${also}
            <div class="story-actions">
              <a class="btn primary" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener">Read full story \u2197\uFE0E</a>
              <button type="button" class="btn ${saved ? 'on' : ''}" data-paction="save" aria-pressed="${saved}">${saved ? '★ Saved' : '☆ Save'}</button>
              <button type="button" class="btn" data-paction="share">Share</button>
            </div>
          </div>
        </article>`;
    }
    stage.classList.remove('from-left', 'from-right');
    if (p.dir) {
      void stage.offsetWidth;
      stage.classList.add(p.dir > 0 ? 'from-right' : 'from-left');
    }
    stage.scrollTop = 0;
  }

  function queueForCategory(catId) {
    const c = findCategory(catId);
    return c ? c.items.map((item, index) => ({ item, index, cat: c })) : [];
  }

  function briefingQueue() {
    const q = [];
    for (const c of selectedCategories()) {
      c.items.slice(0, BRIEF_PER_TOPIC).forEach((item, index) => q.push({ item, index, cat: c }));
    }
    return q;
  }

  function setupPlayer() {
    const player = $('#player');
    $('#player-close').addEventListener('click', () => closePlayer());
    $('#player-prev').addEventListener('click', () => playerStep(-1));
    $('#player-next').addEventListener('click', () => playerStep(1));

    player.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-paction]');
      if (btn) {
        const p = state.player;
        const entry = p && p.queue[p.i];
        const action = btn.dataset.paction;
        if (action === 'save' && entry) {
          const on = toggleSave(entry.item, entry.cat);
          btn.classList.toggle('on', on);
          btn.setAttribute('aria-pressed', on);
          btn.textContent = on ? '★ Saved' : '☆ Save';
        } else if (action === 'share' && entry) share(entry.item);
        else if (action === 'restart') { p.i = 0; p.dir = -1; renderPlayer(); }
        else if (action === 'close') closePlayer();
        else if (action === 'next-cat') {
          location.hash = '#/c/' + btn.dataset.cat;
          openPlayer(queueForCategory(btn.dataset.cat), 0);
        }
        return;
      }
      // Tap the left/right edge of a story to move between stories.
      if (e.target.closest('a, button, details, .also')) return;
      const stage = $('#player-stage');
      if (!stage.contains(e.target)) return;
      const rect = stage.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      if (x < 0.22) playerStep(-1);
      else if (x > 0.78) playerStep(1);
    });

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
      else if (dy > 120 && Math.abs(dy) > Math.abs(dx) * 2 && $('#player-stage').scrollTop <= 0) closePlayer();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!state.player) return;
      if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest('button, a, summary'))) { e.preventDefault(); playerStep(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); playerStep(-1); }
      else if (e.key === 'Escape') { e.preventDefault(); closePlayer(); }
      else if (e.key.toLowerCase() === 's') { const b = $('[data-paction="save"]', player); if (b) b.click(); }
      else if (e.key.toLowerCase() === 'o') { const a = $('.story-actions a', player); if (a) a.click(); }
    });

    window.addEventListener('popstate', () => { if (state.player) closePlayer(true); });
  }

  // ---------- topics dialog ----------

  function openTopics() {
    const dlg = $('#topics-dialog');
    const chosen = new Set(state.topics || DEFAULT_TOPICS);
    const cats = categories();
    $('#topic-grid').innerHTML = cats.map((c) => `
      <button type="button" class="topic" style="--c:${esc(c.color)}" data-topic="${esc(c.id)}" aria-pressed="${chosen.has(c.id)}">
        <span class="topic-emoji">${esc(c.emoji)}</span>
        <span class="topic-name">${esc(c.name)}</span>
        <span class="topic-desc">${esc(c.description)}</span>
        <span class="topic-check" aria-hidden="true">✓</span>
      </button>`).join('');
    updateTopicCount();
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function updateTopicCount() {
    const n = document.querySelectorAll('#topic-grid [aria-pressed="true"]').length;
    const total = document.querySelectorAll('#topic-grid .topic').length;
    $('#topics-count').textContent = n ? `${n} topic${n === 1 ? '' : 's'} · ${n * 10} stories/day` : 'Pick at least one';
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
          toast(`Following ${ids.length} topic${ids.length === 1 ? '' : 's'} ✨`);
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
      else if (action === 'scroll') {
        const track = $('.carousel', el.closest('.row'));
        track.scrollBy({ left: parseInt(el.dataset.dir, 10) * track.clientWidth * 0.9, behavior: 'smooth' });
      }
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
        el.classList.toggle('on', on);
        el.textContent = on ? '★ Saved' : '☆ Save';
        if (!on && route().name === 'saved') render({ keepScroll: true });
      } else if (action === 'share') {
        const found = itemFromEl(el);
        if (found) share(found.item);
      } else if (action === 'open-link') {
        const found = itemFromEl(el);
        if (found) markRead(found.item);
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-action]')) {
        e.preventDefault();
        e.target.click();
      }
      if (e.key === '/' && !state.player && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        $('#search').focus();
      }
    });

    // Broken or hot-link-protected images fall back to the topic emoji.
    document.addEventListener('error', (e) => {
      const img = e.target;
      if (img.tagName === 'IMG' && img.hasAttribute('data-fallback')) {
        const box = img.closest('.media');
        if (box) box.classList.add('noimg');
        img.remove();
      }
    }, true);

    const search = $('#search');
    let t;
    search.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.query = search.value.trim();
        render();
      }, 120);
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { search.value = ''; state.query = ''; render(); search.blur(); }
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
        toast('Could not load that day');
        e.target.value = state.day;
      }
    });

    $('#theme-btn').addEventListener('click', () => {
      const cur = document.documentElement.dataset.theme ||
        (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(KEYS.theme, next); } catch (err) { /* ignore */ }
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
          toast('Fresh stories just landed ✨');
        }
      } catch (err) { /* keep showing what we have */ }
    });
  }

  // ---------- boot ----------

  async function init() {
    $('#view').innerHTML = '<div class="loading"><div class="pulse-loader" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 12h4l3-8 4 16 3-8h6"/></svg></div><p>Loading today\'s stories…</p></div>';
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

  setupEvents();
  setupPlayer();
  setupTopics();
  init();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
