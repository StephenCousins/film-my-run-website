import * as cheerio from 'cheerio';
import { parseJson, runClaude, searchWeb, type ClaudeRunner, type SearchResult } from '@/lib/llm';
import { extractPage, fetchHtml } from '../gather';
import type { Edition, MustCoverEvent } from '../must-cover';
import { SORT_MODEL } from '../models';
import { publishedAt } from '../search';
import type { Candidate } from '../types';
import type { RaceKind } from './tags';

/**
 * The research step of race coverage (spec 2026-12-09): one `claude -p` call
 * with web search and fetch reads the race's own pages and the best outlet
 * reports for an edition, and saves the text of every page it read. Those
 * texts become the story's candidates and so the fact-check's sources: a
 * runner or time that is in no saved page gets dropped downstream.
 */

export interface ResearchPage { url: string; site: string; title: string; text: string }
export interface Research {
  /** ISO date from the race's own site, or null. */
  confirmedStart: string | null;
  /** Roundup only; false for previews. */
  resultsOfficial: boolean;
  /** The writer's brief, never a fact-check source. */
  factSheet: string;
  /** Every page read, with its text. */
  pages: ResearchPage[];
  /** The race's own media only. */
  photo: { url: string; credit: string } | null;
  /** The race's own hosts (no www.): from e.race and the race site the model names. Only their pages
   * may stand in with the research copy, and only their pages may supply the photo. */
  raceHosts: string[];
}

export interface ResearchDeps {
  search: (query: string) => Promise<SearchResult>;
  fetchHtml: (url: string) => Promise<string | null>;
}

const liveDeps: ResearchDeps = { search: (q) => searchWeb(q, { openRouterModel: SORT_MODEL }), fetchHtml };

const TIMEOUT_MS = 15 * 60_000;
const ARGS = ['-p', '--model', 'opus', '--output-format', 'json', '--allowedTools', 'WebSearch,WebFetch',
  '--no-session-persistence', '--strict-mcp-config', '--setting-sources', ''];
const MAX_PAGES = 8;
/** Fetched text shorter than this is a menu or a script shell: the research copy stands in. */
const MIN_FETCHED_TEXT = 500;

const GATHER: Record<RaceKind, string> = {
  preview: `This is a PREVIEW, written two days before the start. Gather:
- the course: distance, climb, time limit, checkpoints, start time and start place;
- the course records (men and women) with their holders and years;
- the field size;
- the entrants worth watching and why (wins, records, recent results), each with the page it came from.
Set resultsOfficial to false.`,
  roundup: `This is a ROUNDUP, written after the finish. Gather:
- the official results: the top 3 or more of each sex, with their finish times;
- any records broken;
- the number of finishers and starters;
- the conditions on the day;
- the story of the race from the race's own report or live tracker, and outlet reports if they add to it.
Set resultsOfficial to true only if you read the official results on the race's own site, results page or tracker.
If no official results exist yet, say so in the factSheet and set resultsOfficial to false.`,
};

export function researchPrompt(e: MustCoverEvent, ed: Edition, kind: RaceKind): string {
  const links = Object.entries(e.race ?? {}).filter(([, u]) => u).map(([k, u]) => `- ${k}: ${u}`);
  return `You are researching a race for Film My Run, a running news site.

Race: ${e.name}${e.aliases.length ? ` (also known as: ${e.aliases.join(', ')})` : ''}
Edition: start ${ed.start}, end ${ed.end} (date status: ${ed.status})
${links.length ? `The race's own links (read these first):\n${links.join('\n')}` : "No links are known: find the race's own site first."}
${e.include ? `Every story on this race must include: ${e.include}` : ''}

${GATHER[kind]}

Rules:
- Confirm this edition's start date on the race's own site. Put it in confirmedStart as YYYY-MM-DD, or null if the race's own site does not give it.
- Every runner you name must come from an entrants or results page you actually read. Never name a runner from memory.
- Every fact, name and time in the factSheet must be in the text of one of the pages you list.
- List at most ${MAX_PAGES} pages you read and used. For pages on the race's own site (entrants, results, race information), copy the page's readable text word for word, not a summary, up to about 8000 characters. For every other page give a text of at most 300 characters: those pages are fetched again later.
- Put the race's own site in raceSite as an https URL, or null if you could not find it.
- Photo: only a press or media photo from the race's own site or media page, at least 900px wide. Never an outlet's photo. Give the page you found it on as pageUrl. Credit it "Photo: <race or named photographer> / <race>". If there is none, photo is null.
- Do not use em dashes anywhere.

Reply with ONLY a JSON object, no prose, in this shape:
{"confirmedStart": "YYYY-MM-DD" or null, "raceSite": "https://..." or null, "resultsOfficial": boolean, "factSheet": "the race facts and the runners to write about, each with the URL it came from", "pages": [{"url": "...", "site": "site name", "title": "page title", "text": "the page's text"}], "photo": {"url": "https://...", "credit": "Photo: ...", "pageUrl": "https://..."} or null}`;
}

const str = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const httpsHost = (x: unknown): string | null => {
  if (!str(x) || !x.startsWith('https://')) return null;
  try { return host(x); } catch { return null; }
};
const raceHostsOf = (e: MustCoverEvent) => [...new Set(Object.values(e.race ?? {}).map(httpsHost).filter((h): h is string => !!h))];
/** A real calendar date written as YYYY-MM-DD ("2027-02-30" is not). */
const isoDate = (x: unknown): x is string =>
  str(x) && /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(new Date(x).getTime()) && new Date(x).toISOString().slice(0, 10) === x;

/** The reply as Research, or null when it is not usable (no readable pages means nothing to fact-check against). */
function asResearch(x: unknown, kind: RaceKind, e: MustCoverEvent): Research | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const pages: ResearchPage[] = (Array.isArray(o.pages) ? o.pages : [])
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && str(p.url) && /^https?:\/\//.test(p.url) && str(p.text))
    .slice(0, MAX_PAGES)
    .map((p) => ({ url: p.url as string, site: str(p.site) ? p.site : host(p.url as string), title: str(p.title) ? p.title : (p.url as string), text: p.text as string }));
  if (!pages.length) return null;
  const site = httpsHost(o.raceSite);
  const raceHosts = [...new Set([...raceHostsOf(e), ...(site ? [site] : [])])];
  const photo = o.photo as Record<string, unknown> | null | undefined;
  const photoHost = httpsHost(photo?.pageUrl);
  return {
    confirmedStart: isoDate(o.confirmedStart) ? o.confirmedStart : null,
    resultsOfficial: kind === 'roundup' && o.resultsOfficial === true,
    factSheet: str(o.factSheet) ? o.factSheet : '',
    pages,
    photo: photo && httpsHost(photo.url) && str(photo.credit) && photoHost && raceHosts.includes(photoHost)
      ? { url: photo.url as string, credit: photo.credit } : null,
    raceHosts,
  };
}

async function viaClaude(e: MustCoverEvent, ed: Edition, kind: RaceKind, run: ClaudeRunner): Promise<Research | null> {
  try {
    const out = JSON.parse(await run(ARGS, researchPrompt(e, ed, kind), TIMEOUT_MS)) as { is_error?: boolean; result?: unknown };
    if (out.is_error || typeof out.result !== 'string') throw new Error(`CLI error: ${String(out.result ?? '').slice(0, 200)}`);
    const r = asResearch(parseJson(out.result.trim()), kind, e);
    if (!r) {
      console.warn(`race research: reply of ${out.result.length} chars was not usable research JSON`);
      throw new Error('reply was not usable research JSON');
    }
    return r;
  } catch (err) {
    console.log(`race research: claude -p failed for ${e.name} (${(err as Error).message.split('\n')[0].slice(0, 200)}), trying a web search`);
    return null;
  }
}

async function viaSearch(e: MustCoverEvent, ed: Edition, kind: RaceKind, deps: ResearchDeps): Promise<Research | null> {
  try {
    const { urls } = await deps.search(`${e.name} ${ed.start.slice(0, 4)} ${kind === 'preview' ? 'preview' : 'results'}`);
    const pages: ResearchPage[] = [];
    for (const url of urls) {
      const html = await deps.fetchHtml(url);
      const text = html ? extractPage(html, url, host(url)).text : null;
      if (!html || !text) continue;
      const $ = cheerio.load(html);
      const title = $('meta[property="og:title"]').attr('content')?.trim() || $('title').first().text().trim() || url;
      pages.push({ url, site: $('meta[property="og:site_name"]').attr('content')?.trim() || host(url), title, text });
    }
    if (!pages.length) return null;
    return { confirmedStart: null, resultsOfficial: false, factSheet: '', pages, photo: null, raceHosts: raceHostsOf(e) };
  } catch (err) {
    console.log(`race research: search fallback failed for ${e.name} (${(err as Error).message.split('\n')[0].slice(0, 200)})`);
    return null;
  }
}

/** Research one edition: claude -p with web tools, else a plain web search; null when both fail. */
export async function researchEdition(
  e: MustCoverEvent, ed: Edition, kind: RaceKind, run: ClaudeRunner = runClaude, deps: ResearchDeps = liveDeps,
): Promise<Research | null> {
  return (await viaClaude(e, ed, kind, run)) ?? viaSearch(e, ed, kind, deps);
}

/**
 * The pages read, as the run's candidates. Each page is fetched again so the
 * fact-check reads the page itself. A page that can't be fetched is dropped. A
 * page that fetches but can't be read as text (a script-built entrants list,
 * say) keeps the research copy only on the race's own site (spec: "the
 * official entrants or results page"); anywhere else it is dropped, so text
 * the model wrote never stands in for an outlet. Only the first candidate
 * carries the photo, and only the race's own (never a page's image).
 */
export async function researchToCandidates(
  r: Research, now: Date, fetchPage: (url: string) => Promise<string | null> = fetchHtml,
): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (const p of r.pages) {
    const html = await fetchPage(p.url);
    if (!html) continue;
    const fetched = extractPage(html, p.url, p.site).text;
    const readable = !!fetched && fetched.length >= MIN_FETCHED_TEXT;
    if (!readable && !r.raceHosts.includes(host(p.url))) continue;
    const first = out.length === 0;
    out.push({
      articleId: 0,
      url: p.url,
      source: p.site,
      title: p.title,
      pubDate: publishedAt(html) || now,
      summary: '',
      text: readable ? fetched : p.text,
      imageUrl: first ? r.photo?.url ?? null : null,
      // The prompt asks for "Photo: ..."; creditLine adds its own "Photo: ".
      photoCredit: first ? r.photo?.credit.replace(/^photo:\s*/i, '') ?? null : null,
    });
  }
  return out;
}
