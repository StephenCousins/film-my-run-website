/**
 * Facts about the parkrun events a Wilson question names (13 Dec 2026): runs held, average finishers, year started.
 * From the app's own published feed (parkrun gave permission for it, parkrun-planner data/README.md), read live and
 * kept for 12 hours, so Wilson knows the same as the app without a pack rebuild. Only the events a question (or the
 * runner's home event) names go into that question, as data: 2,400 events in every prompt would cost more than the
 * rest of the prompt together. No course records: nothing we hold has them.
 */
export const FEED_URL = 'https://pub-4c69a3b209d34089b50f5b62220e2e76.r2.dev/f/fbbb937d8c7bd01a37538079/feed.json';
const KEEP_MS = 12 * 3600_000;

export interface FeedEvent {
  id: string; name: string; country: string; region?: string; runs: number; url?: string;
  finishers?: number; finisherWeeks?: number; anniversary?: { date: string; years: number };
}
interface Feed { asOf: string; events: FeedEvent[] }

let cache: { at: number; feed: Feed } | null = null;

/** The feed, from memory if under 12 hours old; null if it can't be read (Wilson then answers without it). */
export async function loadFeed(fetchFn: typeof fetch = fetch): Promise<Feed | null> {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.feed;
  try {
    const res = await fetchFn(FEED_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const feed = (await res.json()) as Feed;
    cache = { at: Date.now(), feed };
    return feed;
  } catch (e) {
    console.log(`wilson: feed unreadable (${(e as Error).message}), answering without event facts`);
    return cache?.feed ?? null;
  }
}

const norm = (s: string) => ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** The events whose name (4+ letters) or id (5+) appears in the text as whole words, longest names first, at most `max`. */
export function eventsIn(text: string, events: FeedEvent[], max = 4): FeedEvent[] {
  const t = norm(text);
  const found: FeedEvent[] = [];
  for (const e of [...events].sort((a, b) => b.name.length - a.name.length)) {
    const n = norm(e.name);
    // The name, or the event id ("bushy" for Bushy Park), as whole words; 6 counts the padding spaces: 4 letters.
    if (!((n.length >= 6 && t.includes(n)) || (e.id.length >= 5 && t.includes(` ${e.id} `)))) continue;
    if (found.some((f) => norm(f.name).includes(n))) continue; // "Bushy" inside "Bushy Park" already found
    found.push(e);
    if (found.length === max) break;
  }
  return found;
}

/** One line of facts about an event, as of the feed's date. */
export function eventFacts(e: FeedEvent, asOf: string): string {
  // The wiki's "next anniversary" dates are approximate (not always a Saturday), so only the year is given.
  const firstYear = e.anniversary ? Number(e.anniversary.date.slice(0, 4)) - e.anniversary.years : null;
  return [
    `${e.name} (${[e.region, e.country].filter(Boolean).join(', ')}), event page wilson://event/${e.id}`,
    `${e.runs.toLocaleString('en-GB')} runs held by ${asOf}`,
    firstYear ? `started in ${firstYear}` : null,
    e.finishers ? `about ${e.finishers} finishers a run on average over the last ${e.finisherWeeks} weeks (no single week's figure)` : null,
  ].filter(Boolean).join('; ');
}
