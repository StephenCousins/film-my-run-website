// Builds the site assistant's knowledge pack, content/assistant/pack.md, from content/assistant/facts.md and the
// live site (every URL in the sitemap). Read the output: it is exactly what the assistant knows.
//
// Run:   npm run assistant:pack            then commit content/assistant/pack.md and push
// Needs: YOUTUBE_API_KEY in .env for fresh view counts (~101 of the 10,000 daily quota units); without it the last
//        pack's YouTube section is kept. Rebuilt every Monday by .github/workflows/assistant-pack.yml.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { pageSummary } from '@/lib/assistant/html';

const SITE = 'https://filmmyrun.com';
const CHANNEL = 'UCjphxoB7x0A_VhB1CUz3AwA'; // the main Film My Run channel (docs/youtube-stats.md)
// Pages the assistant gets in full (trimmed); everything else is one line of title + description.
const FULL = /^\/(|about|services(\/.*)?|club|training|tools(\/[^/]+)?|games\/fartlex|shop(\/.*)?|discounts|contact|live|races|films|privacy)$/;
const FULL_CHARS = 4000;

async function fetchText(url: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'FilmMyRun-assistant-pack' } });
    if (res.ok) return res.text();
    if (attempt === 3) throw new Error(`${res.status} ${url}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

// [path, heading, characters to keep, from the page's description or its main text]
// Films are in the assistant's always-sent core (src/lib/assistant/search.ts), so they stay short. Blog, news and
// runners are only searched, and a question carries at most 16 passages, so their full text costs next to nothing.
const SECTIONS: [RegExp, string, number, 'description' | 'text'][] = [
  [/^\/blog\//, "Stephen's blog (race reports and stories)", 6000, 'text'],
  [/^\/films\//, "Stephen's films", 300, 'description'],
  [/^\/news\//, 'Recent news stories on the site', 4000, 'text'],
  [/^\/runners\//, 'Runner profiles (elite and notable runners, not Stephen)', 4000, 'text'],
];

/** The channel's 25 most-viewed videos with real counts, so the assistant never quotes a page's marketing figures. */
async function mostWatched(): Promise<string> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error('YOUTUBE_API_KEY is not set (run with .env, see the header)');
  const api = (path: string) => fetchText(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`).then(JSON.parse);
  // Every upload's real count, sorted here: search's order=viewCount is approximate and skipped 81 Yards (106K).
  const channel = await api(`channels?part=statistics,contentDetails&id=${CHANNEL}`);
  const uploads = channel.items[0].contentDetails.relatedPlaylists.uploads;
  const ids: string[] = [];
  let page = '';
  do {
    const list = await api(`playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}${page ? `&pageToken=${page}` : ''}`);
    ids.push(...list.items.map((i: { contentDetails: { videoId: string } }) => i.contentDetails.videoId));
    page = list.nextPageToken ?? '';
  } while (page);
  const videos = { items: [] as unknown[] };
  for (let i = 0; i < ids.length; i += 50) {
    videos.items.push(...(await api(`videos?part=snippet,statistics&id=${ids.slice(i, i + 50).join(',')}`)).items);
  }
  type Video = { id: string; snippet: { title: string; publishedAt: string }; statistics: { viewCount: string } };
  const lines = (videos.items as Video[])
    .sort((a, b) => Number(b.statistics.viewCount) - Number(a.statistics.viewCount))
    .slice(0, 40)
    .map((v, i) => `${i + 1}. [${v.snippet.title}](https://www.youtube.com/watch?v=${v.id}): ${Number(v.statistics.viewCount).toLocaleString('en-GB')} views, published ${v.snippet.publishedAt.slice(0, 10)}`);
  const c = channel.items[0].statistics;
  return [
    `# Film My Run YouTube channel: real figures on ${new Date().toISOString().slice(0, 10)}`,
    `https://www.youtube.com/@filmmyrun has ${Number(c.subscriberCount).toLocaleString('en-GB')} subscribers, ${Number(c.videoCount).toLocaleString('en-GB')} videos and ${Number(c.viewCount).toLocaleString('en-GB')} views in total. These are the only reliable view counts: use them for any question about views or the most-watched videos, not figures quoted on other pages.`,
    'Most-viewed videos:',
    ...lines,
  ].join('\n');
}

/**
 * Stephen's film transcripts (transcripts/*.txt), so the assistant can tell what happened in a film, not just its
 * title. Searched only, never sent whole. Files named by race carry a header; the rest are bare video ids, titled
 * from YouTube's oEmbed (no key needed).
 */
async function filmTranscripts(): Promise<string> {
  const files = (await readdir('transcripts')).filter((f) => f.endsWith('.txt')).sort();
  const items = await mapLimit(files, 6, async (f) => {
    const raw = await readFile(`transcripts/${f}`, 'utf8');
    const head = (k: string) => raw.match(new RegExp(`^${k}: (.+)$`, 'm'))?.[1].trim();
    const id = head('Video ID') ?? head('Video')?.match(/(?:youtu\.be\/|v=)([\w-]{11})/)?.[1];
    if (!id) return null;
    let title = head('Race') ? `${head('Race')} (${head('Date') ?? 'date unknown'})` : '';
    if (!title) {
      try { title = JSON.parse(await fetchText(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`)).title; }
      catch { return null; } // private or deleted video: nothing to link to
    }
    const body = raw.split(/^={10,}$/m).slice(-2).join(' ') // the text after the last header rule
      .replace(/\[\d{1,2}:\d\d(?::\d\d)?\]\s*/g, '').replace(/\[(Music|Applause|Laughter)\]\s*/gi, '').replace(/\s+/g, ' ').trim();
    return body.length > 200 ? `- [${title}](https://www.youtube.com/watch?v=${id}): ${body}` : null;
  });
  const lines = items.filter(Boolean);
  console.log(`${lines.length} of ${files.length} transcripts`);
  return `# Transcripts of Stephen's films (what is said in them; for the story of a race, not for times or results)\n${lines.join('\n')}`;
}

/** Every race on the race dashboard (/races renders in the browser, so the page scrape sees none of it). */
async function raceResults(): Promise<string> {
  type Race = { date: string | null; event: string; type: string | null; distanceKm: number | null; timeHms: string | null; pos: string | null; terrain: string | null; video: string | null };
  const { data } = JSON.parse(await fetchText(`${SITE}/api/races`)) as { data: Race[] };
  const time = (t: string | null) => (t ? t.replace(/^0(\d:)/, '$1') : 'no time recorded');
  const lines = data.map((r) =>
    [r.date ?? 'date unknown', r.event, r.type, r.distanceKm ? `${Number(r.distanceKm.toFixed(1))} km` : null, time(r.timeHms),
     r.pos ? `position ${r.pos}` : null, r.terrain, r.video ? `film: ${r.video}` : null].filter(Boolean).join(' | '));
  const count = (t: string) => data.filter((r) => r.type === t).length;
  return [
    `# Stephen's race results: every race he has run (${data.length} races: ${count('Marathon')} marathons, ${count('Ultra')} ultras)`,
    `From the race dashboard at ${SITE}/races. These are his real finish times and they override any time or race count given anywhere else on the site.`,
    'Use them for any question about his races, times, how often he has run an event, his first or fastest at an event. Count and compare from this list; never estimate. Newest first.',
    'Format: date | race | type | distance | finish time | position | terrain | film',
    ...lines,
  ].join('\n');
}

(async () => {
  // No YouTube key (the weekly GitHub job has none): keep the last pack's YouTube section.
  const youtube = process.env.YOUTUBE_API_KEY
    ? await mostWatched()
    : ((await readFile('content/assistant/pack.md', 'utf8')).match(/^# Film My Run YouTube channel[\s\S]*?(?=\n\n# )/m)?.[0] ?? '');
  const transcripts = await filmTranscripts();
  const results = await raceResults();
  const sitemap = await fetchText(`${SITE}/sitemap.xml`);
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname.replace(/\/$/, ''));
  console.log(`${paths.length} URLs`);

  let failed = 0;
  const pages = await mapLimit(paths, 6, async (path) => {
    try {
      return { path, ...pageSummary(await fetchText(SITE + path)) };
    } catch (e) {
      failed++;
      console.log(`skipped ${path}: ${(e as Error).message}`);
      return null;
    }
  });

  // A page with no title is an error or challenge page served as 200 (GitHub's runners got 40% of them, 13 Dec 2026):
  // refuse to write a pack built from them.
  const blank = pages.filter((p) => p && !p.title);
  if (blank.length > paths.length * 0.02) {
    console.log(`first blank page: ${blank[0]!.path}`);
    throw new Error(`${blank.length} of ${paths.length} pages came back blank; pack not written`);
  }

  const full: string[] = [];
  const lists = new Map<string, string[]>(SECTIONS.map(([, h]) => [h, []]));
  for (const p of pages) {
    if (!p) continue;
    if (FULL.test(p.path || '/')) {
      full.push(`### ${p.title}\nURL: ${SITE}${p.path || '/'}\n${p.text.slice(0, FULL_CHARS)}`);
      continue;
    }
    const section = SECTIONS.find(([re]) => re.test(p.path));
    if (!section) continue;
    const description = p[section[3]].slice(0, section[2]);
    lists.get(section[1])!.push(`- [${p.title}](${SITE}${p.path})${description ? `: ${description}` : ''}`);
  }

  const facts = await readFile('content/assistant/facts.md', 'utf8');
  const pack = [
    `<!-- Generated by npm run assistant:pack on ${new Date().toISOString().slice(0, 10)}. Edit facts.md, not this file. -->`,
    facts.trim(),
    youtube,
    results,
    '# Pages on filmmyrun.com',
    ...full,
    ...[...lists].map(([h, lines]) => `# ${h}\n${lines.join('\n')}`),
    transcripts,
  ].join('\n\n');

  await writeFile('content/assistant/pack.md', pack + '\n');
  console.log(`content/assistant/pack.md: ${pack.length} chars (~${Math.round(pack.length / 4 / 1000)}k tokens), ${failed} pages skipped`);
})();
