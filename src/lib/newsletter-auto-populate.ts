import { prisma } from '@/lib/db';
import { getAllParkruns, getVenueCoordinates, getMetadata, formatTime } from '@/lib/parkrun-db';
import { APP_STORE_URL, type NewsletterPayload, type NewsletterPromo } from '@/lib/newsletter-template';
import { shopItems, type ShopItem } from '@/lib/shop';
import { books, absoluteCover, type Book } from '@/lib/books';
import { CLUB_MONTHLY_PENCE } from '@/lib/club/subscription';
import { FILM_MY_RUN_CHANNEL_ID } from '@/lib/youtube-stats';
import { NEWS_PAGE_OURS_ONLY } from '@/lib/news/present';
import { PARKRUN_MAX_DAYS } from '@/lib/newsletter/checks';
import { chooseNewsStories } from '@/lib/newsletter/same-event';

const WMO_DESCRIPTIONS: Record<number, string> = {
  0: 'clear skies', 1: 'mostly clear skies', 2: 'partly cloudy skies',
  3: 'overcast skies', 45: 'foggy conditions', 48: 'foggy conditions',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow',
  80: 'light rain showers', 81: 'rain showers', 82: 'heavy rain showers',
  95: 'thunderstorms',
};

function ordinalSuffix(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

async function fetchWeather(lat: number, lng: number, date: string): Promise<{ temp: number; description: string } | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=temperature_2m_max,weathercode&timezone=Europe/London&start_date=${date}&end_date=${date}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json();
    const temp = Math.round(data.daily?.temperature_2m_max?.[0] ?? 0);
    const code = data.daily?.weathercode?.[0] ?? -1;
    const description = WMO_DESCRIPTIONS[code] || 'mixed conditions';
    return { temp, description };
  } catch {
    return null;
  }
}

export const DEFAULT_SUBJECT = 'Film My Run Weekly';

/** Weeks since the epoch: drives every weekly rotation, so a re-staged draft picks the same thing. */
export function weekIndex(now: Date = new Date()): number {
  return Math.floor(now.getTime() / (7 * 24 * 60 * 60 * 1000));
}

/** Latest long-form upload from the channel's public RSS feed (no API key); Shorts are skipped. */
async function latestYouTubeVideo(): Promise<{ id: string; title: string } | null> {
  try {
    const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${FILM_MY_RUN_CHANNEL_ID}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const xml = await res.text();
    for (const entry of xml.split('<entry>').slice(1)) {
      const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
      const link = entry.match(/<link rel="alternate" href="([^"]+)"/)?.[1] ?? '';
      const title = entry.match(/<title>([^<]+)<\/title>/)?.[1];
      if (id && title && !link.includes('/shorts/')) return { id, title: decodeXml(title) };
    }
  } catch {
    // fall back to the races table
  }
  return null;
}

function decodeXml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

const money = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function shopPromo(item: ShopItem, baseUrl: string): NewsletterPromo {
  const image = item.images.find((i) => i.position === 'model') ?? item.images[0];
  return {
    kind: 'shop',
    label: 'From the Film My Run shop',
    title: item.name,
    text: `${item.subtitle}. From £${item.priceFrom.toFixed(2)}, and FMR Club members get 15% off.`,
    url: `${baseUrl}/shop/${item.slug}`,
    cta: 'Have a look',
    imageUrl: image?.src,
  };
}

/** Shop, Club, app, in turn, one a week. Exported for the test. */
export function promoForWeek(week: number, baseUrl: string, items: ShopItem[] = shopItems): NewsletterPromo {
  const slot = week % 3;
  if (slot === 0 && items.length) return shopPromo(items[Math.floor(week / 3) % items.length], baseUrl);
  if (slot === 1) {
    return {
      kind: 'club',
      label: 'FMR Club',
      title: 'Join the FMR Club',
      text: `${money(CLUB_MONTHLY_PENCE)} a month gets you 15% off everything in the shop, the ultra training plans, Ask Stephen and Ultra Race Pacing. It also keeps the films coming.`,
      url: `${baseUrl}/club`,
      cta: 'Join the Club',
    };
  }
  return {
    kind: 'app',
    label: 'The Film My Run app',
    title: 'Training plans in your pocket',
    text: 'Free training plans from 5K to 100 miles in the Film My Run app for iPhone, built to the 80/20 method.',
    url: APP_STORE_URL,
    cta: 'Get the app',
  };
}

type BookOfTheWeek = NonNullable<NewsletterPayload['bookOfTheWeek']>;

function bookSection(b: Book, baseUrl: string): BookOfTheWeek {
  return { title: b.title, url: `${baseUrl}${b.path}`, description: b.blurb, imageUrl: absoluteCover(b) };
}

/**
 * One of Stephen's books chosen from the week number alone. Only used when there's no earlier issue with a book
 * in it (see nextBook). Exported for the test.
 */
export function bookForWeek(week: number, baseUrl: string, list: Book[] = books): BookOfTheWeek | undefined {
  const b = list[week % list.length];
  return b ? bookSection(b, baseUrl) : undefined;
}

/** The book an issue featured, matched by its page address (so a change of site address doesn't matter). */
function bookInIssue(issue: SavedIssue, list: Book[]): Book | undefined {
  const url = (issue.content as { bookOfTheWeek?: { url?: unknown } } | null)?.bookOfTheWeek?.url;
  if (typeof url !== 'string') return undefined;
  let path: string;
  try {
    path = new URL(url, 'https://filmmyrun.com').pathname.replace(/\/$/, '');
  } catch {
    return undefined;
  }
  return list.find((b) => b.path === path);
}

/**
 * This week's book: the one after the book in the most recent earlier issue, in the order of the books list.
 * Picking from the week number alone repeated a book when new books were added (the list got longer between
 * two Mondays, so the count shifted). Going on from last week's book doesn't care how long the list is, and a
 * new book simply joins the rotation. Any book already featured in the last few issues (fewer than there are
 * books) is skipped, so every book gets a turn before one comes round again. With no earlier book (or none
 * still in the list) it falls back to the week number. `recent` is newest first. Exported for the test.
 */
export function nextBook(recent: SavedIssue[], week: number, baseUrl: string, list: Book[] = books): BookOfTheWeek | undefined {
  if (!list.length) return undefined;
  const featured = recent.map((issue) => bookInIssue(issue, list));
  const last = featured.find(Boolean);
  if (!last) return bookForWeek(week, baseUrl, list);

  const start = list.indexOf(last) + 1;
  const recentlyUsed = new Set(featured.slice(0, list.length - 1).filter(Boolean));
  for (let i = 0; i < list.length; i++) {
    const b = list[(start + i) % list.length];
    if (!recentlyUsed.has(b)) return bookSection(b, baseUrl);
  }
  return bookSection(list[start % list.length], baseUrl);
}

/** A marathon is 42.195km. 26.2 miles converted to km comes out at 42.165, which is how most marathons are stored. */
const MARATHON_KM = 42.195;
const MARATHON_FROM_MILES_KM = 26.2 * 1.60934; // 42.1647...

/**
 * The race distance as shown in the newsletter. The stored 26.2-mile figure (42.165 or close to it) is shown as
 * the official 42.195km; every other distance, including marathons that really are longer, is shown as stored.
 * Exported for the test.
 */
export function formatRaceDistanceKm(distance: { toString(): string } | number | string | null | undefined): string {
  if (distance === null || distance === undefined) return '';
  const text = String(distance).trim();
  const km = Number(text);
  if (!text || !Number.isFinite(km) || km <= 0) return '';
  if (Math.abs(km - MARATHON_FROM_MILES_KM) < 0.005) return `${MARATHON_KM}km`;
  return `${text}km`;
}

function extractYouTubeId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

/** A saved issue (sent or draft); content is the JSON payload. */
type SavedIssue = { content: unknown };

/** How many past issues each "don't repeat" check looks back over. */
const RECENT_ISSUES = 12;

/** The last few issues, newest first, drafts included (sent_at is when the issue was created). Read once per build. */
async function getRecentIssues(limit: number = RECENT_ISSUES): Promise<SavedIssue[]> {
  return prisma.newsletter_issues.findMany({
    orderBy: { sent_at: 'desc' },
    take: limit,
    select: { content: true },
  });
}

/** News links that appeared in the newest `limit` issues */
function recentlyUsedArticleLinks(issues: SavedIssue[], limit: number = 4): Set<string> {
  const usedLinks = new Set<string>();
  for (const issue of issues.slice(0, limit)) {
    const content = issue.content as Record<string, unknown>;
    const news = content?.news as Array<{ url?: string }> | undefined;
    if (Array.isArray(news)) {
      for (const item of news) {
        if (item.url) usedLinks.add(item.url);
      }
    }
  }
  return usedLinks;
}

/** URLs used for one section in the newest `limit` issues */
function recentlyUsedUrls(issues: SavedIssue[], sectionKey: string, urlField: string, limit: number = 8): Set<string> {
  return new Set(usedPostUrls(issues.slice(0, limit), [sectionKey], urlField).keys());
}

/** The sections of an issue that link to one of Stephen's blog posts. */
export const POST_SECTIONS = ['blogPost', 'fromTheArchives'];

/**
 * Every URL used in the given sections of these issues (newest issue first), with how many issues ago it was
 * last used: 0 means the newest issue. Exported for the test.
 */
export function usedPostUrls(issues: SavedIssue[], keys: string[] = POST_SECTIONS, urlField: string = 'url'): Map<string, number> {
  const used = new Map<string, number>();
  issues.forEach((issue, issuesAgo) => {
    const content = issue.content as Record<string, unknown> | null;
    for (const key of keys) {
      const section = content?.[key] as Record<string, unknown> | undefined;
      const url = section?.[urlField];
      if (typeof url === 'string' && !used.has(url)) used.set(url, issuesAgo);
    }
  });
  return used;
}

/**
 * Choose the archive post. Never this issue's lead post. Otherwise the newest post not used as a lead or
 * archive pick in recent issues; if every one has been used, the one used longest ago (so we don't keep
 * repeating the same post). `posts` must be newest first. Exported for the test.
 */
export function pickArchivePost<T extends { slug: string }>(
  posts: T[],
  used: Map<string, number>,
  leadUrl: string | undefined,
  baseUrl: string
): T | undefined {
  const toUrl = (p: T) => `${baseUrl}/blog/${p.slug}`;
  const ok = posts.filter((p) => toUrl(p) !== leadUrl);
  const fresh = ok.find((p) => !used.has(toUrl(p)));
  if (fresh) return fresh;
  let best: T | undefined;
  for (const p of ok) {
    if (!best || (used.get(toUrl(p)) ?? 0) > (used.get(toUrl(best)) ?? 0)) best = p;
  }
  return best;
}

/** Pick a content pool item by category, using least-recently-used rotation */
async function pickFromPool(
  category: string,
  dryRun: boolean
): Promise<{ title: string; body: string; url: string | null; citation: string | null } | null> {
  // Pick the item with oldest last_used_at (NULLs first = never used)
  const item = await prisma.newsletter_content_pool.findFirst({
    where: { category },
    orderBy: [
      { last_used_at: { sort: 'asc', nulls: 'first' } },
      { id: 'asc' },
    ],
  });

  if (!item) return null;

  if (!dryRun) {
    await prisma.newsletter_content_pool.update({
      where: { id: item.id },
      data: {
        last_used_at: new Date(),
        times_used: { increment: 1 },
      },
    });
  }

  return {
    title: item.title,
    body: item.body,
    url: item.url,
    citation: item.citation,
  };
}

/** Once true (go-live), pull the newsletter's news section from our own published stories. */
async function autoPopulateNewsFromOurStories(
  payload: NewsletterPayload,
  baseUrl: string,
  recent: SavedIssue[]
): Promise<void> {
  const usedLinks = recentlyUsedArticleLinks(recent, 4);

  const stories = await prisma.news_stories.findMany({
    where: { status: 'published' },
    orderBy: { published_at: 'desc' },
    take: 20, // fetch extras so we can filter
    select: { title: true, slug: true, excerpt: true, image_url: true },
  });

  const toUrl = (slug: string) => `${baseUrl}/news/${slug}`;
  // Newest not-yet-sent stories first, never two about the same event.
  const selected = chooseNewsStories(stories, (s) => !usedLinks.has(toUrl(s.slug)));

  if (selected.length > 0) {
    payload.news = selected.map((s) => ({
      title: s.title,
      url: toUrl(s.slug),
      source: 'Film My Run',
      description: s.excerpt || undefined,
      imageUrl: s.image_url || undefined,
    }));
  }
}

async function autoPopulateNews(
  payload: NewsletterPayload,
  baseUrl: string,
  recent: SavedIssue[]
): Promise<void> {
  if (payload.news && payload.news.length > 0) return;

  if (NEWS_PAGE_OURS_ONLY) {
    await autoPopulateNewsFromOurStories(payload, baseUrl, recent);
    return;
  }

  const usedLinks = recentlyUsedArticleLinks(recent, 4);

  // Fetch recent articles, excluding previously sent ones
  const recentArticles = await prisma.articles.findMany({
    orderBy: { pub_date: 'desc' },
    take: 20, // fetch extras so we can filter
    select: { title: true, link: true, source: true, description: true, image_url: true },
  });

  // Same rule as our own stories: newest unsent first, never two about the same event.
  const selected = chooseNewsStories(
    recentArticles.map((a) => ({ ...a, excerpt: a.description })),
    (a) => !usedLinks.has(a.link),
  );

  if (selected.length > 0) {
    payload.news = selected.map((a) => ({
      title: a.title,
      url: a.link,
      source: a.source,
      description: a.description || undefined,
      imageUrl: a.image_url || undefined,
    }));
  }
}

async function autoPopulateBlogPost(
  payload: NewsletterPayload,
  baseUrl: string,
  recent: SavedIssue[]
): Promise<void> {
  if (payload.blogPost) return;

  const usedUrls = recentlyUsedUrls(recent, 'blogPost', 'url', 8);

  const posts = await prisma.posts.findMany({
    where: {
      status: 'published',
      post_type: 'post',
    },
    orderBy: { published_at: 'desc' },
    take: 20,
    select: { title: true, slug: true, excerpt: true, featured_image: true },
  });

  const post = posts.find((p) => !usedUrls.has(`${baseUrl}/blog/${p.slug}`)) || posts[0];
  if (!post) return;

  payload.blogPost = {
    title: post.title,
    url: `${baseUrl}/blog/${post.slug}`,
    snippet: post.excerpt || post.title,
    imageUrl: post.featured_image || undefined,
  };
}

async function autoPopulateVideo(
  payload: NewsletterPayload,
  recent: SavedIssue[]
): Promise<void> {
  if (payload.videoOfTheWeek) return;

  const latest = await latestYouTubeVideo();
  if (latest) {
    payload.videoOfTheWeek = {
      title: latest.title,
      url: `https://youtu.be/${latest.id}`,
      description: 'The latest film on the Film My Run channel',
      thumbnailUrl: `https://img.youtube.com/vi/${latest.id}/hqdefault.jpg`,
    };
    return;
  }

  const usedUrls = recentlyUsedUrls(recent, 'videoOfTheWeek', 'url', 8);

  const races = await prisma.races.findMany({
    where: {
      video_url: { not: null },
    },
    orderBy: { date: 'desc' },
    take: 20,
    select: { event: true, video_url: true, type: true, distance_km: true },
  });

  const race = races.find((r) => r.video_url && !usedUrls.has(r.video_url)) || races[0];
  if (!race?.video_url) return;

  const youtubeId = extractYouTubeId(race.video_url);
  const thumbnailUrl = youtubeId
    ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
    : '';

  if (!thumbnailUrl) return;

  const distanceText = formatRaceDistanceKm(race.distance_km);
  const typeText = race.type || '';
  const description = [typeText, distanceText].filter(Boolean).join(' — ') || 'Watch the race video';

  payload.videoOfTheWeek = {
    title: race.event,
    url: race.video_url,
    description,
    thumbnailUrl,
  };
}

async function autoPopulateArchives(
  payload: NewsletterPayload,
  baseUrl: string,
  recent: SavedIssue[]
): Promise<void> {
  if (payload.fromTheArchives) return;

  // Skip posts that were the lead or the archive pick in any recent issue, not just earlier archive picks
  // (7 Dec 2026 re-ran the 30 Nov lead as its archive post).
  const used = usedPostUrls(recent);
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const posts = await prisma.posts.findMany({
    where: {
      status: 'published',
      post_type: 'post',
      published_at: { lt: sixMonthsAgo },
    },
    orderBy: { published_at: 'desc' },
    take: 200, // plenty, so the rotation doesn't run out of unused posts
    select: { title: true, slug: true, excerpt: true, featured_image: true },
  });

  // Never the same post as this issue's latest post (issue #49 had it twice).
  const post = pickArchivePost(posts, used, payload.blogPost?.url, baseUrl);
  if (!post) return;

  payload.fromTheArchives = {
    title: post.title,
    url: `${baseUrl}/blog/${post.slug}`,
    description: post.excerpt || post.title,
    imageUrl: post.featured_image || undefined,
  };
}

async function autoPopulateAppOfTheWeek(
  payload: NewsletterPayload,
  baseUrl: string,
  dryRun: boolean
): Promise<void> {
  if (payload.appOfTheWeek) return;

  const item = await pickFromPool('tool', dryRun);
  if (!item) return;

  payload.appOfTheWeek = {
    name: item.title,
    url: item.url ? `${baseUrl}${item.url}` : baseUrl,
    description: item.body,
  };
}

async function autoPopulateTrainingTip(
  payload: NewsletterPayload,
  dryRun: boolean
): Promise<void> {
  if (payload.trainingTip) return;

  const item = await pickFromPool('training_tip', dryRun);
  if (!item) return;

  payload.trainingTip = {
    text: item.body,
    citation: item.citation || undefined,
  };
}

async function autoPopulateScience(
  payload: NewsletterPayload,
  dryRun: boolean
): Promise<void> {
  if (payload.scienceSection) return;

  const item = await pickFromPool('science', dryRun);
  if (!item) return;

  payload.scienceSection = {
    text: item.body,
    citation: item.citation || undefined,
  };
}

async function autoPopulateNutrition(
  payload: NewsletterPayload,
  dryRun: boolean
): Promise<void> {
  if (payload.nutritionTip) return;

  const item = await pickFromPool('nutrition', dryRun);
  if (!item) return;

  payload.nutritionTip = {
    text: item.body,
    citation: item.citation || undefined,
  };
}

async function autoPopulateParkrun(
  payload: NewsletterPayload
): Promise<void> {
  if (payload.parkrun) return;

  try {
    const allRuns = await getAllParkruns();
    if (allRuns.length === 0) return;

    const latest = allRuns[0]; // sorted by date DESC
    const runDate = new Date(latest.date);
    if (isNaN(runDate.getTime())) return;
    const daysSince = Math.round((Date.now() - runDate.getTime()) / (1000 * 60 * 60 * 24));

    // Aggregate lifetime stats don't depend on having run this week —
    // gather them either way so the card still shows totals/venues/avg time.
    let totalRuns: number | undefined;
    let venues: number | undefined;
    let avgTime: string | undefined;
    try {
      const meta = await getMetadata();
      const avgSeconds = allRuns.length > 0
        ? Math.round(allRuns.reduce((sum, r) => sum + r.time_seconds, 0) / allRuns.length)
        : 0;

      if (meta.totalParkruns > 0) totalRuns = meta.totalParkruns;
      if (meta.uniqueVenues > 0) venues = meta.uniqueVenues;
      if (avgSeconds > 0) avgTime = formatTime(avgSeconds);
    } catch {
      // Stats are a nice-to-have — don't fail the whole section
    }

    // No parkrun this week: leave the section out rather than print filler.
    if (daysSince > PARKRUN_MAX_DAYS) return;

    const timeParts = latest.time_formatted.split(':');
    const mins = parseInt(timeParts[0], 10);
    const secs = parseInt(timeParts[1], 10);
    const timeText = secs > 0 ? `${mins} minutes ${secs} seconds` : `${mins} minutes`;
    const dateStr = runDate.toISOString().split('T')[0];

    const venueCoords = await getVenueCoordinates().catch(() => []);
    const coords = venueCoords.find(v => v.event.toLowerCase() === latest.event.toLowerCase());
    const weather = coords ? await fetchWeather(coords.latitude, coords.longitude, dateStr) : null;

    let text = `This week I headed to ${latest.event} parkrun`;
    if (weather) {
      text += ` — ${weather.temp}°C with ${weather.description}`;
    }
    text += `. I finished in ${timeText}`;
    if (latest.position) {
      text += ` in ${latest.position}${ordinalSuffix(latest.position)} place`;
    }
    text += '. We\'ll get the video out soon!';

    payload.parkrun = { text, totalRuns, venues, avgTime };
  } catch (e) {
    console.warn('Could not auto-populate parkrun:', e);
  }
}

function autoPopulateIntro(payload: NewsletterPayload): void {
  if (payload.intro) return;

  const parts: string[] = [];

  // Opening
  parts.push('Morning, runners!');

  // Mention parkrun
  if (payload.parkrun) {
    const eventMatch = payload.parkrun.text.match(/headed to (.+?) parkrun/);
    if (eventMatch) {
      parts.push(`I was out at ${eventMatch[1]} parkrun this week.`);
    }
  }

  // Mention blog post
  if (payload.blogPost) {
    parts.push(`This week\'s blog post is "${payload.blogPost.title}" — have a read.`);
  } else if (payload.videoOfTheWeek) {
    parts.push(`We\'ve got a new video for you this week — "${payload.videoOfTheWeek.title}".`);
  }

  // Closing
  parts.push('Plenty to get stuck into below. Enjoy!');

  payload.intro = parts.join(' ');
}

/** One tip a week (training, science, nutrition in turn) instead of all three. Session of the Week is editor-only now. */
async function autoPopulateOneTip(payload: NewsletterPayload, dryRun: boolean): Promise<void> {
  if (payload.trainingTip || payload.scienceSection || payload.nutritionTip) return;
  const pick = [autoPopulateTrainingTip, autoPopulateScience, autoPopulateNutrition][weekIndex() % 3];
  await pick(payload, dryRun);
}

/**
 * Auto-populate all missing sections of a newsletter payload.
 *
 * @param payload - The newsletter payload (sections already provided are preserved)
 * @param baseUrl - The site base URL (e.g. https://filmmyrun.com)
 * @param dryRun - If true, don't update last_used_at in the content pool (for preview)
 */
export async function autoPopulateNewsletter(
  payload: NewsletterPayload,
  baseUrl: string,
  dryRun: boolean = false
): Promise<NewsletterPayload> {
  // The last few issues (drafts too), read once and shared by every "don't repeat" check below.
  const recent = await getRecentIssues();

  // Auto-populate all sections in parallel where possible
  await Promise.all([
    autoPopulateNews(payload, baseUrl, recent),
    autoPopulateBlogPost(payload, baseUrl, recent),
    autoPopulateVideo(payload, recent),
    autoPopulateAppOfTheWeek(payload, baseUrl, dryRun),
    autoPopulateOneTip(payload, dryRun),
    autoPopulateParkrun(payload),
  ]);

  await autoPopulateArchives(payload, baseUrl, recent); // after the latest post, so it can avoid it

  if (!payload.promo) payload.promo = promoForWeek(weekIndex(), baseUrl);
  if (!payload.bookOfTheWeek) payload.bookOfTheWeek = nextBook(recent, weekIndex(), baseUrl);

  // A subject that says what's inside, not the same line every week. Stephen can still edit it.
  if (payload.subject === DEFAULT_SUBJECT) {
    const lead = payload.blogPost?.title ?? payload.videoOfTheWeek?.title;
    if (lead) payload.subject = lead;
  }

  // Intro depends on other sections being populated, so run last
  autoPopulateIntro(payload);

  return payload;
}
