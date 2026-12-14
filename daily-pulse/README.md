# Daily Pulse 📰⚡

A fast, mobile-friendly news site. Pick the topics you care about and get the **top 10 stories of the day in each**, with a short summary of each one. You can browse them as swipeable "stories" or as a ranked list.

- **14 topics:** World, Tech, AI, Business & Markets, Science & Space, Health, Sports, Movies & TV, Music, Gaming, Fashion & Clothing, Trending Now (Google Trends), Crypto & Web3, Climate & Environment
- **Interactive:** full-screen story player (swipe, tap the edges, or use ← →), "Brief me" mode (top 3 from each of your topics), carousels, expandable cards
- **Personal:** topic picker, read tracking and progress rings, saved stories, search, dark/light mode. Everything is stored on the device; there are no accounts.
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

**Ranking.** Each story is scored on recency, its position in the publisher's feed, whether it has a summary and an image, and Google search volume (Trending only). Headlines that several outlets cover are grouped together, and that wider coverage boosts the story. It then appears with "Also covered by …" links. Each source is limited to 3 stories per topic to keep the mix varied.

**Summaries.** Summaries come from the publisher's own description. HTML and boilerplate ("The post … appeared first on …", "Continue reading…") are stripped, and the text is cut to 1–2 sentences, with extra context available behind "More context". No AI or API key is needed.

## Deploy (about 5 minutes)

1. Create a new GitHub repository and push this folder to its `main` branch:
   ```bash
   cd daily-pulse
   git init -b main
   git add .
   git commit -m "Daily Pulse"
   git remote add origin https://github.com/<you>/daily-pulse.git
   git push -u origin main
   ```
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and run **Update news & deploy** (it also runs on every push and every 3 hours).
4. Visit `https://<you>.github.io/daily-pulse/` on desktop or phone. On a phone, choose **Add to Home Screen** to install it as an app.

## Run locally

- **Without Node:** open `index.html` in a browser. It uses the snapshot in `data/`.
- **With Node 18+:**
  ```bash
  npm run fetch   # refresh data/ from the live feeds
  npm run serve   # http://localhost:8080 (enables the offline service worker)
  ```

## Customise

- **Add or change topics and feeds:** edit [`scripts/sources.js`](scripts/sources.js). Each topic has an `id`, `name`, `emoji`, `color`, `description` and a list of `feeds` (`{ name, url, weight? }`). Any RSS or Atom feed works.
- **Default topics for new visitors:** `DEFAULT_TOPICS` in [`assets/app.js`](assets/app.js).
- **Update frequency:** the `cron` line in [`.github/workflows/update-news.yml`](.github/workflows/update-news.yml).
- **Archive length:** set the `KEEP_DAYS` environment variable (default 14).

If a feed goes down, it's skipped and the other feeds still fill the topic. If fewer than 30 stories come back in total, the update is aborted and the previous data stays live.
