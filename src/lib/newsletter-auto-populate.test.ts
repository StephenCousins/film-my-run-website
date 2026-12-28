/**
 * Builds a whole draft from fixed sample data and checks the result, so a change to the builder or template
 * can't quietly bring back an old mistake. Database, parkrun DB and the network are faked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const NOW = new Date('2026-11-16T07:05:00Z'); // a Monday
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const post = (slug: string, daysAgo: number) => ({ title: slug, slug, excerpt: `${slug} excerpt`, featured_image: null, published_at: day(daysAgo) });
const db = {
  issues: [] as { content: unknown }[],
  issueQueries: [] as unknown[],
  posts: [post('new-race', 2), post('old-race', 400), post('older-race', 500)],
  stories: [
    { title: 'S1', slug: 's1', excerpt: 'one', image_url: null },
    { title: 'S2', slug: 's2', excerpt: 'two', image_url: null },
    { title: 'S3', slug: 's3', excerpt: 'three', image_url: null },
    { title: 'S4', slug: 's4', excerpt: 'four', image_url: null },
  ],
  parkrunDaysAgo: 2,
};

vi.mock('@/lib/db', () => ({
  prisma: {
    newsletter_issues: { findMany: async (args: unknown) => (db.issueQueries.push(args), db.issues) },
    news_stories: { findMany: async () => db.stories },
    articles: { findMany: async () => [] },
    posts: {
      findMany: async ({ where }: { where: { published_at?: { lt: Date } } }) =>
        db.posts.filter((p) => !where.published_at || p.published_at < where.published_at.lt),
    },
    races: { findMany: async () => [] },
    newsletter_content_pool: {
      findFirst: async ({ where }: { where: { category: string } }) => ({ title: `${where.category} title`, body: `${where.category} body`, url: '/tools/x', citation: null }),
      update: async () => ({}),
    },
  },
}));
vi.mock('@/lib/parkrun-db', () => ({
  getAllParkruns: async () => [{ date: day(db.parkrunDaysAgo).toISOString(), event: 'Horsham', time_formatted: '20:15', position: 12, time_seconds: 1215 }],
  getMetadata: async () => ({ totalParkruns: 300, uniqueVenues: 80 }),
  getVenueCoordinates: async () => [],
  formatTime: (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
}));

const { autoPopulateNewsletter, DEFAULT_SUBJECT, bookForWeek, nextBook, formatRaceDistanceKm, usedPostUrls, pickArchivePost } = await import('./newsletter-auto-populate');
const { books } = await import('./books');
const { checkIssue } = await import('./newsletter/checks');
const { buildNewsletterHtml } = await import('./newsletter-template');

const BASE = 'https://filmmyrun.com';
const build = () => autoPopulateNewsletter({ subject: DEFAULT_SUBJECT }, BASE, true);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  db.issues = [];
  db.issueQueries = [];
  db.parkrunDaysAgo = 2;
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('youtube.com/feeds')
      ? new Response('<feed><entry><yt:videoId>abcdefghijk</yt:videoId><link rel="alternate" href="https://www.youtube.com/watch?v=abcdefghijk"/><title>New film</title></entry></feed>')
      : new Response('{}', { status: 500 }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('autoPopulateNewsletter (whole draft)', () => {
  it('builds a draft that passes every check', async () => {
    const p = await build();
    expect(p.subject).toBe('new-race');
    expect(p.blogPost?.url).toBe(`${BASE}/blog/new-race`);
    expect(p.fromTheArchives?.url).toBe(`${BASE}/blog/old-race`);
    expect(p.videoOfTheWeek?.url).toBe('https://youtu.be/abcdefghijk');
    expect(p.news?.map((n) => n.url)).toEqual([`${BASE}/news/s1`, `${BASE}/news/s2`, `${BASE}/news/s3`]);
    expect(p.parkrun?.text).toContain('Horsham parkrun');
    expect(p.promo).toBeDefined();
    expect(p.bookOfTheWeek?.url).toMatch(/^https:\/\/filmmyrun\.com\/book/);
    expect(p.intro).toMatch(/^Morning, runners!/);
    expect(checkIssue(p, { now: NOW, lastParkrun: day(2) })).toEqual([]);

    const html = buildNewsletterHtml(p, '#unsub', BASE);
    expect(html).toContain('href="https://filmmyrun.com/news/s1?utm_source=newsletter');
    for (const s of ['s2', 's3']) expect(html).toContain(`href="https://filmmyrun.com/news/${s}?utm_source=newsletter`);
  });

  it('book of the week works through every book before repeating', () => {
    const urls = Array.from({ length: 20 }, (_, w) => bookForWeek(1000 + w, BASE)!.url); // two rounds of up to 10 books
    const n = new Set(urls).size;
    expect(urls.slice(0, n)).toEqual(urls.slice(n, 2 * n));
    expect(bookForWeek(0, BASE, [])).toBeUndefined();
  });

  it('book of the week goes on from the book in the last issue, whatever the length of the list', () => {
    const issueWith = (path: string) => ({ content: { bookOfTheWeek: { url: `${BASE}${path}` } } });
    const runners = books.findIndex((b) => b.slug === 'runners-what-are-we-like');
    // 28 Dec 2026: the list grew from 5 to 8 to 10 books in a week, and the week number landed on Runners twice.
    const pick = nextBook([issueWith('/book/runners-what-are-we-like'), issueWith('/book/parkrun-controversies')], 2973, BASE)!;
    expect(pick.url).toBe(`${BASE}${books[(runners + 1) % books.length].path}`);
    expect(pick.url).not.toContain('runners-what-are-we-like');
  });

  it('book of the week works through every book (new ones too) before repeating', () => {
    const issues: { content: unknown }[] = [];
    const seen: string[] = [];
    for (let w = 0; w < books.length * 2; w++) {
      const b = nextBook(issues, 3000 + w, BASE)!;
      seen.push(b.url);
      issues.unshift({ content: { bookOfTheWeek: b } });
    }
    expect(new Set(seen.slice(0, books.length)).size).toBe(books.length);
    expect(seen.slice(books.length)).toEqual(seen.slice(0, books.length));
  });

  it('book of the week skips a book featured in the last few issues', () => {
    const issueWith = (b: (typeof books)[number]) => ({ content: { bookOfTheWeek: { url: `${BASE}${b.path}` } } });
    // Last issue had book 0; the issue before had book 1 (say Stephen swapped it by hand), so the pick is book 2.
    const pick = nextBook([issueWith(books[0]), issueWith(books[1])], 0, BASE)!;
    expect(pick.url).toBe(`${BASE}${books[2].path}`);
  });

  it('book of the week falls back to the week number with no usable history', () => {
    expect(nextBook([], 1234, BASE)).toEqual(bookForWeek(1234, BASE));
    const gone = [{ content: { bookOfTheWeek: { url: `${BASE}/book/no-longer-listed` } } }, { content: {} }, { content: null }];
    expect(nextBook(gone, 1234, BASE)).toEqual(bookForWeek(1234, BASE));
    expect(nextBook([], 0, BASE, [])).toBeUndefined();
  });

  it('a draft built after last week\'s issue picks a different book', async () => {
    db.issues = [{ content: { bookOfTheWeek: { url: `${BASE}/book/runners-what-are-we-like` } } }];
    const p = await build();
    expect(p.bookOfTheWeek?.url).not.toBe(`${BASE}/book/runners-what-are-we-like`);
  });

  it('shows a marathon stored as 26.2 miles in km as the official 42.195km', () => {
    expect(formatRaceDistanceKm('42.165')).toBe('42.195km');
    expect(formatRaceDistanceKm(42.165)).toBe('42.195km');
    expect(formatRaceDistanceKm({ toString: () => '42.165' })).toBe('42.195km'); // a Prisma Decimal
    expect(formatRaceDistanceKm('42.195')).toBe('42.195km');
    expect(formatRaceDistanceKm('43.774')).toBe('43.774km'); // a longer marathon stays as it is
    expect(formatRaceDistanceKm('160.934')).toBe('160.934km');
    expect(formatRaceDistanceKm('48.28')).toBe('48.28km');
    expect(formatRaceDistanceKm(null)).toBe('');
    expect(formatRaceDistanceKm('0')).toBe('');
  });

  it('the archive never repeats the latest post', async () => {
    db.posts = [post('only-old', 400), post('also-old', 500)];
    const p = await build();
    expect(p.blogPost?.url).toBe(`${BASE}/blog/only-old`);
    expect(p.fromTheArchives?.url).toBe(`${BASE}/blog/also-old`);
    db.posts = [post('new-race', 2), post('old-race', 400), post('older-race', 500)];
  });

  it('no parkrun card when the last run was before this weekend', async () => {
    db.parkrunDaysAgo = 9;
    const p = await build();
    expect(p.parkrun).toBeUndefined();
    expect(p.intro).not.toMatch(/parkrun/);
  });

  it('news already sent in recent issues is skipped', async () => {
    db.issues = [{ content: { news: [{ url: `${BASE}/news/s1` }] } }];
    const p = await build();
    expect(p.news?.map((n) => n.url)).toEqual([`${BASE}/news/s2`, `${BASE}/news/s3`, `${BASE}/news/s4`]);
  });

  it('never puts two stories about the same event in one issue (7 Dec 2026)', async () => {
    const saved = db.stories;
    db.stories = [
      { title: "Cheptegei takes first marathon win in humid Shanghai as Tele claims women's race", slug: 'a', excerpt: 'one', image_url: null },
      { title: 'Joshua Cheptegei wins Shanghai Marathon for first victory over 26.2 miles', slug: 'b', excerpt: 'two', image_url: null },
      ...saved,
    ];
    try {
      const p = await build();
      expect(p.news?.map((n) => n.url)).toEqual([`${BASE}/news/a`, `${BASE}/news/s1`, `${BASE}/news/s2`]);
    } finally {
      db.stories = saved;
    }
  });
});

describe('From the Archives never repeats a recent post', () => {
  const url = (slug: string) => `${BASE}/blog/${slug}`;
  const issue = (lead?: string, archive?: string) => ({
    content: { ...(lead && { blogPost: { url: url(lead) } }), ...(archive && { fromTheArchives: { url: url(archive) } }) },
  });
  const posts = ['a', 'b', 'c', 'd'].map((slug) => ({ slug })); // newest first
  const pick = (issues: { content: unknown }[], lead?: string) =>
    pickArchivePost(posts, usedPostUrls(issues), lead && url(lead), BASE)?.slug;

  it('picks the newest post when none has been used', () => {
    expect(pick([])).toBe('a');
  });

  it("skips last issue's lead post", () => {
    expect(pick([issue('a')])).toBe('b');
  });

  it('skips the archive pick from five issues ago', () => {
    expect(pick([issue(), issue(), issue(), issue(), issue(undefined, 'a')])).toBe('b');
  });

  it("skips this issue's own lead post", () => {
    expect(pick([], 'a')).toBe('b');
  });

  it('when every post was used recently, picks the one used longest ago', () => {
    // newest issue first: d last week, b two weeks ago, a three, c four (and this issue's lead never counts)
    expect(pick([issue('d'), issue(undefined, 'b'), issue('a'), issue(undefined, 'c')])).toBe('c');
    expect(pick([issue('d'), issue(undefined, 'b'), issue('c'), issue(undefined, 'a')], 'a')).toBe('c');
  });

  it('remembers how many issues ago each post was last used', () => {
    expect([...usedPostUrls([issue('a', 'b'), issue('c', 'a')])]).toEqual([[url('a'), 0], [url('b'), 0], [url('c'), 1]]);
  });

  it("the 7 Dec 2026 case: last week's lead is not this week's archive post", async () => {
    db.issues = [issue('old-race')];
    const p = await build();
    expect(p.blogPost?.url).toBe(url('new-race'));
    expect(p.fromTheArchives?.url).toBe(url('older-race'));
  });

  it('draft issues count too, and the issues are read once', async () => {
    db.issues = [{ content: { ...issue(undefined, 'old-race').content } }]; // a staged draft looks the same
    const p = await build();
    expect(p.fromTheArchives?.url).toBe(url('older-race'));
    expect(db.issueQueries).toHaveLength(1);
    expect(JSON.stringify(db.issueQueries[0])).not.toMatch(/status/);
  });
});
