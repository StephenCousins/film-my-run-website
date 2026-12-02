import * as cheerio from 'cheerio';
import { prisma } from '@/lib/db';
import { searchWeb } from '@/lib/llm';
import { NOT_NEWS_DOMAINS } from './config';
import { fetchHtml } from './gather';
import { SORT_MODEL } from './models';
import { publishedAt } from './search';

/**
 * Upstream discovery (2 Dec 2026, Stephen: "I want us to be first"). The running magazines rewrite
 * general and foreign press: the Atacama arrests were in Chilean and French papers days before our
 * feeds had them. Each daily run searches the web for the last two days' running news in four
 * languages and stores what it finds as feed items, which the sorter then judges like any other.
 * Claude's web search on the Max credit only (~5 calls, ~30p a day); without the key it is skipped.
 * GDELT was tried first and answered about 1 call in 10; Google News RSS is personal-use only.
 */
export function sweepQueries(now: Date): string[] {
  const day = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  return [
    `running news ${day}: marathon, ultramarathon, trail race, parkrun`,
    `runner or marathon runner arrested, dies, rescued, missing, disqualified or banned, ${day}`,
    `noticias corredores maratón ultramaratón trail ${day}`,
    `actualité coureurs trail ultra marathon ${day}`,
    `notizie podisti maratona ultramaratona trail ${day}`,
  ];
}

/** Pages that call themselves news within this long count; a search also returns old pages. */
const FRESH_MS = 2 * 86_400_000;

export interface SweepDeps {
  search: (query: string) => Promise<string[]>;
  fetchHtml: (url: string) => Promise<string | null>;
  known: (url: string, title: string) => Promise<boolean>;
  store: (a: { link: string; title: string; source: string; pubDate: Date; imageUrl: string | null }) => Promise<void>;
}

const liveDeps: SweepDeps = {
  search: async (q) => (await searchWeb(q, { maxResults: 10, blockedDomains: NOT_NEWS_DOMAINS, openRouterModel: SORT_MODEL, claudeOnly: true })).urls,
  fetchHtml,
  known: async (link, title) => !!(await prisma.articles.findFirst({ where: { OR: [{ link }, { title }] }, select: { id: true } })),
  store: async (a) => { await prisma.articles.create({ data: { guid: a.link, link: a.link, title: a.title, source: a.source, pub_date: a.pubDate, image_url: a.imageUrl, category: 'running' } }); },
};

/** Stores the fresh pages the searches find; returns how many. Never throws: a failed search is a quiet day. */
export async function sweepTheWeb(now: Date, deps: SweepDeps = liveDeps): Promise<number> {
  const seen = new Set<string>();
  let stored = 0;
  for (const q of sweepQueries(now)) {
    let urls: string[];
    try {
      urls = await deps.search(q);
    } catch (e) {
      console.warn(`sweep: skipped (${(e as Error).message.slice(0, 160)})`);
      return stored; // no key, or the credit is off for the run: the other queries would fail the same way
    }
    for (const url of urls) {
      let host: string;
      try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { continue; }
      if (seen.has(url) || NOT_NEWS_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) continue;
      seen.add(url);
      const html = await deps.fetchHtml(url);
      if (!html) continue;
      const when = publishedAt(html);
      if (!when || now.getTime() - when.getTime() > FRESH_MS || when.getTime() > now.getTime() + 86_400_000) continue;
      const $ = cheerio.load(html);
      // Section and home pages ("Maratona: gare, risultati e notizie") say they are a website, not an article.
      const ogType = $('meta[property="og:type"]').attr('content');
      if ((ogType && ogType !== 'article') || new URL(url).pathname.length <= 1) continue;
      const title = ($('meta[property="og:title"]').attr('content') || $('title').first().text()).trim();
      if (!title || (await deps.known(url, title))) continue;
      const source = $('meta[property="og:site_name"]').attr('content')?.trim() || host;
      const image = $('meta[property="og:image"]').attr('content');
      await deps.store({ link: url, title, source, pubDate: when, imageUrl: image ? new URL(image, url).toString() : null });
      stored++;
    }
  }
  console.log(`sweep: ${stored} new pages`);
  return stored;
}
