/*
 * News categories and the free RSS/Atom feeds used for each one.
 * Shared by the Node fetcher (require) and the browser preview harness (window.NewsSources).
 * `weight` nudges a source's stories up or down in the ranking (default 0).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NewsSources = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORIES = [
    {
      id: 'world', name: 'World News', emoji: '🌍', color: '#3b82f6',
      description: 'Top headlines from around the globe',
      feeds: [
        { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', weight: 0.2 },
        { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
        { name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml' },
        { name: 'The Guardian', url: 'https://www.theguardian.com/world/rss' },
        { name: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml' },
      ],
    },
    {
      id: 'tech', name: 'Tech', emoji: '💻', color: '#8b5cf6',
      description: 'Gadgets, apps, startups and big tech',
      feeds: [
        { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
        { name: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
        { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
        { name: 'Wired', url: 'https://www.wired.com/feed/rss' },
        { name: 'Engadget', url: 'https://www.engadget.com/rss.xml' },
      ],
    },
    {
      id: 'ai', name: 'AI', emoji: '🤖', color: '#10b981',
      description: 'Artificial intelligence, models and research',
      feeds: [
        { name: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
        { name: 'The Verge', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
        { name: 'VentureBeat', url: 'https://venturebeat.com/category/ai/feed/' },
        { name: 'MIT Technology Review', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed', weight: 0.2 },
        { name: 'Ars Technica', url: 'https://arstechnica.com/ai/feed/' },
      ],
    },
    {
      id: 'business', name: 'Business & Markets', emoji: '📈', color: '#f59e0b',
      description: 'Economy, companies and the markets',
      feeds: [
        { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
        { name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
        { name: 'The Guardian', url: 'https://www.theguardian.com/uk/business/rss' },
        { name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml' },
      ],
    },
    {
      id: 'science', name: 'Science & Space', emoji: '🔬', color: '#06b6d4',
      description: 'Discoveries, research and space exploration',
      feeds: [
        { name: 'ScienceDaily', url: 'https://www.sciencedaily.com/rss/top/science.xml' },
        { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml' },
        { name: 'New Scientist', url: 'https://www.newscientist.com/feed/home/' },
        { name: 'Space.com', url: 'https://www.space.com/feeds/all' },
        { name: 'NASA', url: 'https://www.nasa.gov/news-release/feed/' },
      ],
    },
    {
      id: 'health', name: 'Health', emoji: '🩺', color: '#ef4444',
      description: 'Medicine, wellbeing and public health',
      feeds: [
        { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/health/rss.xml' },
        { name: 'NPR', url: 'https://feeds.npr.org/1128/rss.xml' },
        { name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Health.xml' },
        { name: 'ScienceDaily', url: 'https://www.sciencedaily.com/rss/health_medicine.xml' },
      ],
    },
    {
      id: 'sports', name: 'Sports', emoji: '⚽', color: '#22c55e',
      description: 'Scores, transfers and big games',
      feeds: [
        { name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml' },
        { name: 'ESPN', url: 'https://www.espn.com/espn/rss/news' },
        { name: 'The Guardian', url: 'https://www.theguardian.com/uk/sport/rss' },
        { name: 'Sky Sports', url: 'https://www.skysports.com/rss/12040' },
      ],
    },
    {
      id: 'movies', name: 'Movies & TV', emoji: '🎬', color: '#e11d48',
      description: 'Box office, streaming, trailers and Hollywood',
      feeds: [
        { name: 'Variety', url: 'https://variety.com/v/film/feed/' },
        { name: 'Deadline', url: 'https://deadline.com/feed/' },
        { name: 'The Hollywood Reporter', url: 'https://www.hollywoodreporter.com/feed/' },
        { name: '/Film', url: 'https://www.slashfilm.com/feed/' },
        { name: 'IndieWire', url: 'https://www.indiewire.com/feed/' },
      ],
    },
    {
      id: 'music', name: 'Music', emoji: '🎵', color: '#ec4899',
      description: 'New releases, artists and tours',
      feeds: [
        { name: 'Pitchfork', url: 'https://pitchfork.com/rss/news/' },
        { name: 'Billboard', url: 'https://www.billboard.com/feed/' },
        { name: 'Rolling Stone', url: 'https://www.rollingstone.com/music/feed/' },
        { name: 'NME', url: 'https://www.nme.com/news/music/feed' },
      ],
    },
    {
      id: 'gaming', name: 'Gaming', emoji: '🎮', color: '#6366f1',
      description: 'Games, consoles and esports',
      feeds: [
        { name: 'IGN', url: 'https://www.ign.com/rss/articles/feed' },
        { name: 'Polygon', url: 'https://www.polygon.com/rss/index.xml' },
        { name: 'PC Gamer', url: 'https://www.pcgamer.com/rss/' },
        { name: 'Eurogamer', url: 'https://www.eurogamer.net/feed' },
        { name: 'Kotaku', url: 'https://kotaku.com/rss' },
      ],
    },
    {
      id: 'fashion', name: 'Fashion & Clothing', emoji: '👗', color: '#d946ef',
      description: 'Runways, streetwear, drops and style',
      feeds: [
        { name: 'Vogue', url: 'https://www.vogue.com/feed/rss' },
        { name: 'Hypebeast', url: 'https://hypebeast.com/feed' },
        { name: 'Fashionista', url: 'https://fashionista.com/.rss/full/' },
        { name: 'The Guardian', url: 'https://www.theguardian.com/fashion/rss' },
        { name: 'WWD', url: 'https://wwd.com/feed/' },
      ],
    },
    {
      id: 'trends', name: 'Trending Now', emoji: '🔥', color: '#f97316',
      description: 'What the world is searching for right now',
      feeds: [
        { name: 'Google Trends US', url: 'https://trends.google.com/trending/rss?geo=US' },
        { name: 'Google Trends UK', url: 'https://trends.google.com/trending/rss?geo=GB' },
        { name: 'Google Trends Canada', url: 'https://trends.google.com/trending/rss?geo=CA', weight: -0.2 },
        { name: 'Google Trends Australia', url: 'https://trends.google.com/trending/rss?geo=AU', weight: -0.2 },
      ],
    },
    {
      id: 'crypto', name: 'Crypto & Web3', emoji: '🪙', color: '#eab308',
      description: 'Bitcoin, blockchain and digital assets',
      feeds: [
        { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
        { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
        { name: 'Decrypt', url: 'https://decrypt.co/feed' },
      ],
    },
    {
      id: 'climate', name: 'Climate & Environment', emoji: '🌱', color: '#16a34a',
      description: 'Climate change, energy and nature',
      feeds: [
        { name: 'The Guardian', url: 'https://www.theguardian.com/environment/rss' },
        { name: 'Inside Climate News', url: 'https://insideclimatenews.org/feed/' },
        { name: 'Grist', url: 'https://grist.org/feed/' },
        { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', weight: -0.2 },
      ],
    },
  ];

  return { CATEGORIES };
});
