/*
 * Feed parsing, summarising and ranking. Pure JS with no dependencies so it runs
 * both in Node (scripts/fetch-news.js) and in a browser (window.NewsCore).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NewsCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HOUR = 3600 * 1000;

  // ---------- text helpers ----------

  const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–',
    rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»', copy: '©', reg: '®',
    trade: '™', bull: '•', middot: '·', deg: '°', euro: '€', pound: '£', yen: '¥', cent: '¢',
    eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú',
    ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', times: '×', prime: '′',
    thinsp: ' ', ensp: ' ', emsp: ' ', zwj: '', zwnj: '', shy: '',
  };

  function decodeEntities(s) {
    if (!s) return '';
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
      }
      const v = ENTITIES[e] !== undefined ? ENTITIES[e] : ENTITIES[e.toLowerCase()];
      return v !== undefined ? v : m;
    });
  }

  function unCdata(s) {
    return (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  }

  /** Raw element text -> markup string (CDATA unwrapped, one level of entities decoded). */
  function markup(raw) {
    const s = raw || '';
    return /<!\[CDATA\[/.test(s) ? unCdata(s) : decodeEntities(s);
  }

  function stripTags(html) {
    return (html || '')
      .replace(/<(script|style|figure|figcaption|iframe|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|div|li|h\d|blockquote)>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
  }

  function collapse(s) {
    return (s || '').replace(/[\u00a0\s]+/g, ' ').trim();
  }

  /** Raw element text -> clean plain text. */
  function plainText(raw) {
    return collapse(decodeEntities(stripTags(markup(raw))));
  }

  /** Like plainText, but keeps paragraph boundaries as sentence breaks (for summaries). */
  function richText(raw) {
    const html = markup(raw)
      // Hypebeast-style bullet "Summary" blocks run sentences together; the body that follows is cleaner.
      .replace(/<p>\s*<strong>\s*Summary\s*<\/strong>\s*<\/p>\s*<p>[\s\S]*?<\/p>/i, ' ')
      .replace(/<(script|style|figure|figcaption|iframe|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/?(p|div|li|ul|ol|h\d|blockquote|section|article|table|tr)(\s[^>]*)?>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return decodeEntities(html)
      .split(/\n+/)
      .map(collapse)
      .filter(Boolean)
      .map((p) => (/[.!?…:;"”’)\]]$/.test(p) ? p : p + '.'))
      .join(' ');
  }

  function isMostlyLatin(s) {
    const letters = s.match(/\p{L}/gu) || [];
    if (!letters.length) return true;
    const latin = s.match(/\p{Script=Latin}/gu) || [];
    return latin.length / letters.length > 0.6;
  }

  const BOILERPLATE = [
    /The post .{0,300}? appeared first on .{0,120}?\.?$/i,
    /\bContinue reading\b.*$/i,
    /\bRead (the )?(full|more)( story| article)?\b.{0,80}$/i,
    /\[(…|\.\.\.|&hellip;)\]/g,
    /\bClick here\b.*$/i,
    /\(Opens in a new window\)/gi,
    /\bThis article originally appeared on .*$/i,
    /\bSign up for .{0,80}newsletter.*$/i,
    /\bView Entire Post\b.*$/i,
    /\bComments\s*$/i,
    /\((Image|Photo|Video) credit:[^)]*\)/gi,
    /^Summary\.?\s+/i,
  ];

  function removeBoilerplate(text) {
    let t = text;
    for (const re of BOILERPLATE) t = t.replace(re, ' ');
    return collapse(t);
  }

  const ABBREV = /(\b[A-Z]|\b(Mr|Mrs|Ms|Dr|St|Sr|Jr|vs|No|Inc|Co|Corp|Ltd|Gov|Sen|Rep|Gen|Lt|Col|Prof|Mt|Jan|Feb|Aug|Sept?|Oct|Nov|Dec)|U\.S|U\.K|U\.N|E\.U)\.$/;

  function splitSentences(text) {
    // Split only at terminal punctuation followed by whitespace and a capital/number,
    // so decimals ("5.4") and domains ("cnn.com") stay intact.
    const parts = text.split(/(?<=[.!?…]["'”’)\]]*)\s+(?=["“‘'(\[]?[A-Z0-9])/);
    const out = [];
    for (const raw of parts) {
      const p = raw.trim();
      if (!p) continue;
      const prev = out[out.length - 1];
      if (prev && (prev.length < 25 || ABBREV.test(prev))) out[out.length - 1] = prev + ' ' + p;
      else out.push(p);
    }
    return out;
  }

  function truncateWords(text, max) {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–—-]+$/, '') + '…';
  }

  function normalizeForCompare(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  /**
   * Builds a short summary (1–2 sentences) plus optional extra context
   * from the publisher's description/content.
   */
  function summarize(text, title) {
    let t = removeBoilerplate(text || '');
    if (!t) return { summary: '', more: '' };
    const nt = normalizeForCompare(title || '');
    if (nt && normalizeForCompare(t).startsWith(nt)) {
      // Drop a leading repeat of the headline.
      const words = (title || '').split(/\s+/).length;
      t = t.split(/\s+/).slice(words).join(' ').replace(/^[\s:–—-]+/, '');
    }
    if (normalizeForCompare(t) === nt) return { summary: '', more: '' };
    const sentences = splitSentences(t);
    let summary = '';
    let i = 0;
    while (i < sentences.length && (summary.length < 140 || i < 1) && i < 3) {
      const next = summary ? summary + ' ' + sentences[i] : sentences[i];
      if (summary && next.length > 320) break;
      summary = next;
      i++;
    }
    summary = truncateWords(summary, 320);
    let more = '';
    while (i < sentences.length && more.length < 500) {
      more = more ? more + ' ' + sentences[i] : sentences[i];
      i++;
    }
    more = truncateWords(more, 650);
    return { summary, more };
  }

  // ---------- XML helpers ----------

  function escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function blocks(xml, tag) {
    const re = new RegExp('<' + escRe(tag) + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + escRe(tag) + '>', 'gi');
    const out = [];
    let m;
    while ((m = re.exec(xml))) out.push(m[0]);
    return out;
  }

  function tagText(block, tag) {
    const re = new RegExp('<' + escRe(tag) + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + escRe(tag) + '>', 'i');
    const m = block.match(re);
    return m ? m[1] : '';
  }

  /** All opening (or self-closing) tags with the given name, as raw strings. */
  function openTags(block, tag) {
    const re = new RegExp('<' + escRe(tag) + '(?:\\s[^>]*)?/?>', 'gi');
    return block.match(re) || [];
  }

  function attr(tagStr, name) {
    const re = new RegExp('\\s' + escRe(name) + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i');
    const m = tagStr.match(re);
    return m ? decodeEntities(m[2] !== undefined ? m[2] : m[3]) : '';
  }

  function cleanUrl(u) {
    let url = collapse(decodeEntities(unCdata(u || '')));
    if (url.startsWith('//')) url = 'https:' + url;
    if (!/^https?:\/\//i.test(url)) return '';
    try {
      const parsed = new URL(url);
      for (const k of [...parsed.searchParams.keys()]) {
        if (/^(utm_|mc_|fbclid|gclid|cmpid|ito)/i.test(k)) parsed.searchParams.delete(k);
      }
      return parsed.toString();
    } catch (e) {
      return '';
    }
  }

  function parseDate(s) {
    const t = collapse(unCdata(s || ''));
    if (!t) return 0;
    const d = Date.parse(t);
    return Number.isFinite(d) ? d : 0;
  }

  function looksLikeImage(url) {
    return /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(url) || /\/(image|images|img|photo|media)\//i.test(url);
  }

  function upgradeImage(url) {
    if (!url) return '';
    // BBC thumbnails are 240px wide by default; request a larger rendition.
    return url.replace(/(ichef\.bbci\.co\.uk\/(?:ace\/(?:standard|ws)|news))\/\d{2,4}\//, '$1/800/');
  }

  function findImage(block, htmlBits) {
    let best = '';
    let bestW = -1;
    for (const t of openTags(block, 'media:content')) {
      const url = attr(t, 'url');
      const medium = attr(t, 'medium');
      const type = attr(t, 'type');
      if (!url) continue;
      if (medium && medium !== 'image') continue;
      if (!medium && type && !/^image\//i.test(type)) continue;
      if (!medium && !type && !looksLikeImage(url)) continue;
      const w = parseInt(attr(t, 'width'), 10) || 0;
      if (w > bestW) { best = url; bestW = w; }
    }
    if (!best) {
      const th = openTags(block, 'media:thumbnail');
      for (const t of th) {
        const w = parseInt(attr(t, 'width'), 10) || 0;
        if (attr(t, 'url') && w > bestW) { best = attr(t, 'url'); bestW = w; }
      }
    }
    if (!best) {
      for (const t of openTags(block, 'enclosure')) {
        if (/^image\//i.test(attr(t, 'type')) || looksLikeImage(attr(t, 'url'))) { best = attr(t, 'url'); break; }
      }
    }
    if (!best) {
      const pic = tagText(block, 'ht:picture') || tagText(block, 'ht:news_item_picture');
      if (pic) best = collapse(unCdata(pic));
    }
    if (!best) {
      for (const html of htmlBits) {
        const imgs = (html || '').match(/<img\s[^>]*>/gi) || [];
        for (const img of imgs) {
          const src = attr(img, 'src') || attr(img, 'data-src');
          const w = parseInt(attr(img, 'width'), 10);
          if (!src || (w && w < 50) || /feedburner|gravatar|pixel|tracking|1x1|emoji/i.test(src)) continue;
          best = src;
          break;
        }
        if (best) break;
      }
    }
    return upgradeImage(cleanUrl(best));
  }

  function parseTraffic(s) {
    const m = collapse(s).match(/([\d.,]+)\s*([KMB])?/i);
    if (!m) return 0;
    const n = parseFloat(m[1].replace(/,/g, ''));
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
    return Math.round(n * mult);
  }

  const SOCIAL = /^(x|twitter|instagram|facebook|tiktok|youtube|reddit|threads|linkedin)$/i;
  const SOCIAL_HOST = /^https?:\/\/([^/]+\.)?(x|twitter|instagram|facebook|tiktok|youtube|reddit|threads)\.(com|net)\//i;

  /** Parses an RSS 2.0 / RSS 1.0 / Atom / Google Trends document into raw stories. */
  function parseFeed(xml, feed) {
    const source = feed.name;
    const isAtom = !/<rss[\s>]/i.test(xml) && /<feed[\s>]/i.test(xml);
    const items = isAtom ? blocks(xml, 'entry') : blocks(xml, 'item');
    const out = [];
    items.forEach((block, position) => {
      const title = plainText(tagText(block, 'title'));
      let link = '';
      if (isAtom) {
        const links = openTags(block, 'link');
        const alt = links.find((l) => !attr(l, 'rel') || attr(l, 'rel') === 'alternate');
        link = attr(alt || links[0] || '', 'href');
      } else {
        link = tagText(block, 'link');
        if (!cleanUrl(link)) {
          const guid = openTags(block, 'guid')[0];
          if (guid && attr(guid, 'isPermaLink') !== 'false') link = tagText(block, 'guid');
        }
      }
      const date = parseDate(
        tagText(block, 'pubDate') || tagText(block, 'dc:date') || tagText(block, 'published') ||
        tagText(block, 'updated') || tagText(block, 'a10:updated'));
      const descRaw = tagText(block, 'description') || tagText(block, 'summary') || tagText(block, 'media:description');
      const contentRaw = tagText(block, 'content:encoded') || tagText(block, 'content');
      const story = {
        title,
        url: cleanUrl(link),
        source,
        publishedAt: date,
        position,
        feedSize: items.length,
        weight: feed.weight || 0,
        image: findImage(block, [markup(contentRaw), markup(descRaw)]),
        text: '',
        trend: null,
        also: [],
      };

      // Google Trends: the item title is the search term; news items carry the actual stories.
      const newsItems = blocks(block, 'ht:news_item');
      if (newsItems.length) {
        const query = title;
        const trafficLabel = collapse(unCdata(tagText(block, 'ht:approx_traffic')));
        const related = newsItems.map((n) => ({
          title: plainText(tagText(n, 'ht:news_item_title')),
          url: cleanUrl(tagText(n, 'ht:news_item_url')),
          source: plainText(tagText(n, 'ht:news_item_source')),
          snippet: plainText(tagText(n, 'ht:news_item_snippet')),
          picture: tagText(n, 'ht:news_item_picture'),
        })).filter((n) => n.title && n.url && !SOCIAL.test(n.source) && !SOCIAL_HOST.test(n.url) && isMostlyLatin(n.title));
        if (!related.length || !isMostlyLatin(query)) return;
        const lead = related[0];
        story.title = truncateWords(lead.title, 150);
        story.url = lead.url;
        story.source = lead.source || source;
        story.trend = { query, traffic: parseTraffic(trafficLabel), trafficLabel };
        story.image = upgradeImage(cleanUrl(unCdata(lead.picture))) || story.image;
        const snippet = related.find((n) => n.snippet);
        let text = snippet ? snippet.snippet : '';
        if (!text) {
          text = `Searches for “${query}” are spiking${trafficLabel ? ' (' + trafficLabel + ' searches)' : ''}.`;
          const other = related.find((n) => normalizeForCompare(n.title) !== normalizeForCompare(lead.title));
          if (other) text += ` Also making headlines: “${truncateWords(other.title, 120)}”${other.source ? ' (' + other.source + ')' : ''}.`;
        }
        story.text = text;
        story.also = related.slice(1, 4).map((n) => ({ source: n.source || 'News', url: n.url, title: n.title }));
      } else {
        const desc = richText(descRaw);
        const content = richText(contentRaw);
        story.text = desc.length >= 80 || !content ? desc : content;
        if (content.length > story.text.length && story.text.length < 200) story.text = content;
        story.title = truncateWords(story.title, 150);
      }
      if (story.title && story.url && isMostlyLatin(story.title)) out.push(story);
    });
    return out;
  }

  // ---------- ranking ----------

  const STOP = new Set(('a an and are as at be been but by for from has have he her his how in into is it its ' +
    'more new not of on or our over says she so than that the their them they this to up was we were what when ' +
    'which who why will with after amid about could would should can just you your now first year years day says said ' +
    'report reports video watch live update updates latest news here gets get set ' +
    'say told week month people time make take also one two three last next back still may like other there some ' +
    'been being had did does all any only out off per cent percent while where because before during under between ' +
    'against through very most much many such him these those then').split(' '));

  /** Light suffix stripping so "bids"/"bid" and "rigged"/"rig" compare equal. */
  function stem(w) {
    if (/^\d+$/.test(w) || w.length <= 4) return w;
    if (w.endsWith('ies') && w.length > 5) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 6) return undouble(w.slice(0, -3));
    if (w.endsWith('ed') && w.length > 5) return undouble(w.slice(0, -2));
    if (/(ss|us|is)$/.test(w)) return w;
    if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
    if (w.endsWith('s')) return w.slice(0, -1);
    return w;
  }

  function undouble(w) {
    return /([b-df-hj-np-tv-z])\1$/.test(w) ? w.slice(0, -1) : w;
  }

  function tokens(text) {
    return new Set(normalizeForCompare(text).split(' ')
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map(stem)
      .filter((w) => !STOP.has(w)));
  }

  // Previews/live blogs and finished reports are different developments even when the teams or names match.
  const FORWARD_LOOKING = /\b(preview|predictions?|team news|how to watch|where to (?:watch|stream)|live stream|odds|what to expect|line-?ups?|head-to-head)\b/i;
  const SCORE = /\b\d{1,3}\s*[-–]\s*\d{1,3}\b/g;
  const MATCHUP = /^(.*?)\s(?:v|vs\.?|versus|\d{1,3}\s*[-–]\s*\d{1,3})\s(.*)$/i;
  const SAME_EVENT_WINDOW = 48 * HOUR;

  function scoresIn(title) {
    return (title.match(SCORE) || []).map((s) => s.replace(/\s|–/g, (c) => (c === '–' ? '-' : '')));
  }

  /** Team/competitor words around "A v B" or "A 2-1 B", so different fixtures never merge. */
  function matchupIn(title) {
    const m = title.match(MATCHUP);
    if (!m) return null;
    const left = m[1].split(/[:|,–—]/).pop();
    const right = m[2].split(/[:|,–—]/)[0];
    const t = tokens(left + ' ' + right);
    return t.size ? t : null;
  }

  /** Index of how many stories in a pool use each token; rare shared words are strong evidence. */
  function documentFrequency(pool) {
    const df = new Map();
    for (const s of pool) for (const w of s.words) df.set(w, (df.get(w) || 0) + 1);
    return df;
  }

  /** Measures how strongly two stories overlap. Exported for testing and tuning. */
  function eventEvidence(a, b, df, poolSize) {
    const e = { blocked: '' };
    if (a.publishedAt && b.publishedAt && Math.abs(a.publishedAt - b.publishedAt) > SAME_EVENT_WINDOW) e.blocked = 'time';
    else if (FORWARD_LOOKING.test(a.title) !== FORWARD_LOOKING.test(b.title)) e.blocked = 'preview';
    else {
      const sa = scoresIn(a.title), sb = scoresIn(b.title);
      const ma = matchupIn(a.title), mb = matchupIn(b.title);
      if (sa.length && sb.length && !sa.some((x) => sb.includes(x))) e.blocked = 'score';
      else if (ma && mb && ![...ma].some((w) => mb.has(w))) e.blocked = 'fixture';
    }
    const weight = (w) => Math.log(1 + poolSize / (df.get(w) || 1));
    const sum = (set) => { let n = 0; for (const w of set) n += weight(w); return n; };
    const rareLimit = Math.max(2, Math.round(poolSize * 0.03));

    let titleShared = 0, titleW = 0;
    for (const w of a.tokens) if (b.tokens.has(w)) { titleShared++; titleW += weight(w); }
    let sharedN = 0, sharedW = 0, rare = 0;
    for (const w of a.words) {
      if (!b.words.has(w)) continue;
      sharedN++;
      sharedW += weight(w);
      if ((df.get(w) || 0) <= rareLimit) rare++;
    }
    const ta = sum(a.tokens), tb = sum(b.tokens), wa = sum(a.words), wb = sum(b.words);
    e.titleShared = titleShared;
    e.titleCover = titleW / (Math.min(ta, tb) || 1);
    e.sharedN = sharedN;
    e.rare = rare;
    e.cover = sharedW / (Math.min(wa, wb) || 1);
    e.coverBoth = sharedW / (Math.max(wa, wb) || 1);
    return e;
  }

  /**
   * Decides whether two stories report the same event. Headlines alone miss rewrites
   * ("asks to be freed" vs "seeks to overturn conviction"), so the opening paragraph is
   * compared too, with rare words (names, places, organisations) weighted most. Stories
   * must still share at least two headline words, which keeps separate developments
   * about the same person or company apart.
   */
  function sameEvent(a, b, df, poolSize) {
    const e = eventEvidence(a, b, df, poolSize);
    if (e.blocked || e.titleShared < 2) return false;
    if (e.titleShared >= 3 && e.titleCover >= 0.5) return true;
    if (e.titleCover >= 0.75) return true;
    return e.titleCover >= 0.25 && e.rare >= 2 && e.sharedN >= 4 && e.cover >= 0.3;
  }

  /**
   * Groups stories (sorted best-first) into clusters that each describe one event.
   * Stories join only by matching the cluster's lead, so related-but-different
   * follow-ups cannot chain together through an intermediate article.
   */
  function clusterStories(pool) {
    for (const s of pool) {
      const head = s.trend ? s.trend.query + ' ' + s.title : s.title;
      s.tokens = tokens(head);
      s.words = new Set([...s.tokens, ...tokens((s.text || '').slice(0, 320))]);
    }
    const df = documentFrequency(pool);
    const clusters = [];
    for (const s of pool) {
      const home = clusters.find((c) => sameEvent(c.lead, s, df, pool.length));
      if (home) home.members.push(s);
      else clusters.push({ lead: s, members: [s] });
    }
    return clusters;
  }

  function hashId(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function scoreStory(s, now) {
    const ageH = s.publishedAt ? Math.max(0, (now - s.publishedAt) / HOUR) : 12;
    const recency = 2.2 * Math.exp(-ageH / 20);
    const prominence = 1.2 * (1 - s.position / Math.max(s.feedSize, 10));
    const richness = (s.text.length > 60 ? 0.35 : -0.8) + (s.image ? 0.25 : 0);
    const trend = s.trend && s.trend.traffic ? 0.7 * Math.log10(s.trend.traffic + 1) : 0;
    return recency + prominence + richness + trend + s.weight;
  }

  /** Picks the top `limit` stories: fresh, prominent, widely covered and from a mix of sources. */
  function rankStories(stories, opts) {
    const now = opts.now;
    const limit = opts.limit || 10;
    const maxPerSource = opts.maxPerSource || 3;

    const seenUrl = new Set();
    let pool = stories.filter((s) => {
      const key = s.url.replace(/[?#].*$/, '');
      if (seenUrl.has(key)) return false;
      seenUrl.add(key);
      return true;
    });

    // Prefer the last ~36h; widen the window if a category is quiet.
    for (const hours of [36, 72, 24 * 7, Infinity]) {
      const fresh = pool.filter((s) => !s.publishedAt || now - s.publishedAt <= hours * HOUR);
      if (fresh.length >= limit * 1.5 || hours === Infinity) { pool = fresh; break; }
    }
    // Ignore items dated in the future (bad feed clocks) beyond a small tolerance.
    pool = pool.filter((s) => !s.publishedAt || s.publishedAt - now < 6 * HOUR);

    for (const s of pool) s.score = scoreStory(s, now);
    pool.sort((a, b) => b.score - a.score);

    // Group coverage of the same event; extra sources boost the story.
    const clusters = clusterStories(pool);
    for (const c of clusters) {
      const sources = new Set(c.members.map((m) => m.source));
      c.score = c.lead.score + 0.9 * Math.min(sources.size - 1, 4);
    }
    clusters.sort((a, b) => b.score - a.score);

    const picked = [];
    const perSource = {};
    for (const pass of [maxPerSource, Infinity]) {
      for (const c of clusters) {
        if (picked.length >= limit) break;
        if (picked.includes(c)) continue;
        const src = c.lead.source;
        if ((perSource[src] || 0) >= pass) continue;
        perSource[src] = (perSource[src] || 0) + 1;
        picked.push(c);
      }
    }
    picked.sort((a, b) => b.score - a.score);

    return picked.map((c) => {
      const s = c.lead;
      const { summary, more } = summarize(s.text, s.title);
      const also = s.also.slice();
      for (const m of c.members.slice(1)) {
        if (m.source !== s.source && !also.some((a) => a.source === m.source)) also.push({ source: m.source, url: m.url, title: m.title });
      }
      const story = {
        id: hashId(s.url),
        title: s.title,
        summary,
        more,
        url: s.url,
        source: s.source,
        image: s.image || (c.members.find((m) => m.image) || {}).image || '',
        publishedAt: s.publishedAt ? new Date(s.publishedAt).toISOString() : null,
        also: also.slice(0, 4),
      };
      if (s.trend) story.trend = s.trend;
      return story;
    });
  }

  async function mapLimit(list, limit, fn) {
    const results = new Array(list.length);
    let next = 0;
    async function worker() {
      while (next < list.length) {
        const i = next++;
        results[i] = await fn(list[i], i);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
    return results;
  }

  /**
   * Fetches every feed and returns an "edition": the top stories per category.
   * `fetchText(url)` must resolve to the response body or throw.
   */
  async function buildEdition(options) {
    const { categories, fetchText } = options;
    const now = options.now || Date.now();
    const limit = options.limit || 10;
    const log = options.log || function () {};

    const urls = [...new Set(categories.flatMap((c) => c.feeds.map((f) => f.url)))];
    const bodies = {};
    const failed = [];
    await mapLimit(urls, options.concurrency || 8, async (url) => {
      try {
        bodies[url] = await fetchText(url);
      } catch (e) {
        failed.push({ url, error: String(e && e.message || e) });
        log('✗ ' + url + ' — ' + (e && e.message || e));
      }
    });

    const out = [];
    for (const cat of categories) {
      const stories = [];
      for (const feed of cat.feeds) {
        const body = bodies[feed.url];
        if (!body) continue;
        try {
          const parsed = parseFeed(body, feed);
          if (!parsed.length) log('⚠ ' + cat.id + ': no items in ' + feed.url);
          stories.push(...parsed);
        } catch (e) {
          failed.push({ url: feed.url, error: 'parse: ' + e.message });
          log('✗ parse ' + feed.url + ' — ' + e.message);
        }
      }
      const items = rankStories(stories, { now, limit });
      log('✓ ' + cat.id + ': ' + items.length + ' stories from ' + stories.length + ' candidates');
      out.push({
        id: cat.id,
        name: cat.name,
        emoji: cat.emoji,
        color: cat.color,
        description: cat.description,
        items,
      });
    }

    const nowDate = new Date(now);
    return {
      generatedAt: nowDate.toISOString(),
      date: nowDate.toISOString().slice(0, 10),
      categories: out,
      stats: { feeds: urls.length, failed: failed.length },
    };
  }

  return {
    decodeEntities, plainText, summarize, splitSentences, parseFeed, rankStories, buildEdition, hashId,
    clusterStories, eventEvidence,
  };
});
