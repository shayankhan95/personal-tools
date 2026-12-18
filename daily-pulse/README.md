# Daily Pulse

A fast, mobile-friendly news site. Pick the topics you care about and get the **top 10 stories of the day in each**, with a short summary of each one. Read them as an editorial front page, or play them as full-screen "stories".

- **14 topics:** World, Tech, AI, Business & Markets, Science & Space, Health, Sports, Movies & TV, Music, Gaming, Fashion & Clothing, Trending Now (Google Trends), Crypto & Web3, Climate & Environment
- **Interactive:** full-screen story player with segmented progress, auto-advance, pause (button, `P`, or press-and-hold), swipe, edge taps and `←` `→`; "Brief me" mode (top 3 from each of your topics); a story rail per topic
- **Personal:** topic picker, read tracking, saved stories, search, dark/light mode. Everything is stored on the device; there are no accounts.
- **Archive:** browse the last 14 days with the edition picker
- **Installable PWA:** add it to your phone's home screen and it works offline once loaded
- **Free:** uses public RSS feeds with no API keys, runs on GitHub Actions, and is hosted on GitHub Pages

## How it works

```
GitHub Actions (every 3h) ──► scripts/fetch-news.js
                                 │  fetches ~60 RSS/Atom feeds (scripts/sources.js)
                                 │  parses, de-duplicates, clusters & ranks (scripts/news-core.js)
                                 ▼
                       data/latest.js  +  data/archive/YYYY-MM-DD.js
                                 ▼
                 GitHub Pages ──► index.html + assets/app.js (static PWA)
```

**Ranking.** Each story is scored on recency, its position in the publisher's feed, whether it has a summary and an image, and Google search volume (Trending only). Each source is limited to 3 stories per topic to keep the mix varied.

**Grouping coverage.** When several publishers report the same event, they are grouped into one story with "Also reported by …" links, and the wider coverage boosts its rank. Two reports are grouped when their headlines share most of their distinctive words, or when they share at least two headline words and their opening paragraphs confirm the match on rare words such as names, places and organisations. To keep separate developments apart, reports are never grouped when they are more than 48 hours apart, when one is a preview and the other is a result, when they cover different fixtures ("A v B") or scores, or when they only match an intermediate article rather than the group's lead.

**Summaries.** Summaries come from the publisher's own description. HTML and boilerplate ("The post … appeared first on …", "Continue reading…") are stripped, and the text is cut to 1–2 sentences, with extra context available behind "More context". No AI or API key is needed. Nothing is invented: stories without a summary or photo are shown with a typographic layout rather than generated content.

## Design

- **Brand:** ink `#111318`, red `#D71920` (used sparingly), paper `#FAFAF8`, night `#0B0B0C`. The masthead uses the Daily Pulse logo: the red "D" symbol is drawn as SVG and the wordmark is an alpha mask (`assets/wordmark.png`), so it is recoloured for light and dark modes.
- **Type:** Newsreader for headlines and reading text, Inter for interface text, loaded from Google Fonts (and cached by the service worker for offline use).
- **Icons:** [Lucide](https://lucide.dev) (ISC licence), inlined as an SVG sprite in `index.html`.

## Deploy (about 5 minutes)

The site lives in the `daily-pulse/` folder of the repo. The workflow is at the repo root in `.github/workflows/update-news.yml`, because GitHub only reads workflows from there.

1. Push the repo to GitHub (`main` branch).
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and run **Update news & deploy** (it also runs on every push and every 3 hours).
4. Visit `https://<you>.github.io/<repo>/` on desktop or phone. On a phone, choose **Add to Home Screen** to install it as an app.

## Run locally

- **Without Node:** open `index.html` in a browser. It uses the snapshot in `data/`.
- **With Node 18+:**
  ```bash
  npm run fetch   # refresh data/ from the live feeds
  npm run serve   # http://localhost:8080 (enables the offline service worker)
  ```

## Customise

- **Add or change topics and feeds:** edit [`scripts/sources.js`](scripts/sources.js). Each topic has an `id`, `name`, `description` and a list of `feeds` (`{ name, url, weight? }`). Any RSS or Atom feed works. The older `emoji` and `color` fields are still written to the data for compatibility but are no longer shown.
- **Default topics for new visitors:** `DEFAULT_TOPICS` in [`assets/app.js`](assets/app.js).
- **Update frequency:** the `cron` line in [`.github/workflows/update-news.yml`](../.github/workflows/update-news.yml).
- **Archive length:** set the `KEEP_DAYS` environment variable (default 14).

If a feed goes down, it's skipped and the other feeds still fill the topic. If fewer than 30 stories come back in total, the update is aborted and the previous data stays live.
