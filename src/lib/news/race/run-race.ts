import { prisma } from '@/lib/db';
import { queueBreakingPush } from '@/lib/push/breaking-push';
import { storyImage } from '../image';
import { recordSocialSkip, socialCapReached, socialPostForStory, type SocialDeps } from '@/lib/social/post';
import { CAP_REACHED, RACE_CAP_REACHED } from '@/lib/social/rules';
import { MUST_COVER, type Edition, type MustCoverEvent } from '../must-cover';
import { readFile } from 'node:fs/promises';
import { NewsRunError, errorText, runNews, storyContent } from '../run';
import { sortItem } from '../sort';
import { storyDeps } from '../story';
import type { Candidate, RunLog, StoryToPublish } from '../types';
import { daysAfterEnd, dueEditions } from './due';
import { researchEdition, researchToCandidates, type Research } from './research';
import { raceTagsFor, tagRaceStory, type RaceKind } from './tags';

/**
 * The race job (spec 2026-12-09): a preview two days before, and a roundup after, every
 * must-cover trail ultra, written from the race's own pages and published through the daily
 * run's pipeline exactly as news:story does. The guards here are what stand between a wrong
 * date or unofficial results and the site, the app push and social.
 */

type Due = { event: MustCoverEvent; edition: Edition; kind: RaceKind };
type Tag = { event: string; edition: string; kind: RaceKind; storyId: number };

export interface RaceDeps {
  due: (now: Date, tagged: Tag[]) => Due[];
  research: (e: MustCoverEvent, ed: Edition, kind: RaceKind) => Promise<Research | null>;
  toCandidates: (r: Research, now: Date) => Promise<Candidate[]>;
  runNews: typeof runNews;
  /** Tags the published story (found by slug) as this edition's preview/roundup. */
  tag: (slug: string, event: string, edition: string, kind: RaceKind) => Promise<boolean>;
  push: (story: { slug: string; title: string }) => Promise<void>;
  raceTags: (events: string[]) => Promise<Tag[]>;
  /** Overrides for the social step's deps (tests); live by default. */
  social: Partial<SocialDeps>;
}

const liveDeps: RaceDeps = {
  due: (now, tagged) => dueEditions(now, tagged),
  research: (e, ed, kind) => researchEdition(e, ed, kind),
  toCandidates: (r, now) => researchToCandidates(r, now),
  runNews,
  tag: async (slug, event, edition, kind) => {
    const s = await prisma.news_stories.findUnique({ where: { slug }, select: { id: true } });
    return s ? tagRaceStory(s.id, event, edition, kind) : false;
  },
  push: (story) => queueBreakingPush(story),
  raceTags: (events) => raceTagsFor(events),
  social: {},
};

/** Cost guard: published stories per run (the rest wait a day), and research calls (the slow, costly part). */
export const MAX_STORIES = 3;
export const MAX_RESEARCH = 5;

const NOTE: Record<RaceKind, string> = {
  preview: 'A preview: the race has not started. Name only runners on the entrant list.',
  roundup: 'A roundup from the official results.',
};

const urlHost = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** storyImage trying the first candidate (the one carrying the race photo) first, then any other source's: no photo, no story (Stephen, 13 Dec 2026). */
const firstCandidateImage = (candidates: Candidate[]): typeof storyImage =>
  (b, slug, o) => storyImage({ ...b, items: [...b.items.filter((i) => i.url === candidates[0].url), ...b.items.filter((i) => i.url !== candidates[0].url)] }, slug, o);

/** The edition `--event` means: the next start after today for a preview, the most recent finish for a roundup. */
function nearestEdition(e: MustCoverEvent, kind: RaceKind, now: Date): Edition | undefined {
  const after = e.editions.map((ed) => ({ ed, n: daysAfterEnd(now, ed) }));
  if (kind === 'roundup') return after.filter((x) => x.n >= 0).sort((a, b) => a.n - b.n)[0]?.ed;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
  return e.editions.filter((ed) => ed.start > today).sort((a, b) => a.start.localeCompare(b.start))[0];
}

/** One RunLog for the run's news_runs row: every edition's spend, failed editions' included. */
export const raceRunLog = (logs: RunLog[]): RunLog | undefined => logs.length ? {
  ...logs[0],
  published: logs.flatMap((l) => l.published), notPublished: logs.flatMap((l) => l.notPublished), skipped: logs.flatMap((l) => l.skipped),
  costUsd: logs.reduce((a, l) => a + l.costUsd, 0), claudeCostUsd: logs.reduce((a, l) => a + l.claudeCostUsd, 0),
} : undefined;

export async function runRace(opts: {
  now: Date; dryRun: boolean; event?: string; kind?: RaceKind; outDir?: string; deps?: Partial<RaceDeps>;
}): Promise<{ published: { slug: string; event: string; kind: RaceKind }[]; skipped: { event: string; kind: RaceKind; reason: string }[]; logs: RunLog[] }> {
  const d: RaceDeps = { ...liveDeps, ...opts.deps };
  const { now, dryRun } = opts;
  const published: { slug: string; event: string; kind: RaceKind }[] = [];
  const skipped: { event: string; kind: RaceKind; reason: string }[] = [];
  const logs: RunLog[] = [];

  let todo: Due[];
  if (opts.event) {
    if (!opts.kind) throw new Error('--event needs --kind preview or --kind roundup');
    const want = opts.event.toLowerCase();
    const event = MUST_COVER.find((e) => e.name.toLowerCase() === want || e.aliases.some((a) => a.toLowerCase() === want));
    if (!event) throw new Error(`${opts.event} is not on the must-cover list`);
    const edition = nearestEdition(event, opts.kind, now);
    if (!edition) return { published, skipped: [{ event: event.name, kind: opts.kind, reason: 'no edition to cover' }], logs };
    const tags = await d.raceTags([event.name]);
    if (tags.some((t) => t.edition === edition.start && t.kind === opts.kind))
      return { published, skipped: [{ event: event.name, kind: opts.kind, reason: 'already covered' }], logs };
    todo = [{ event, edition, kind: opts.kind }];
  } else {
    todo = d.due(now, await d.raceTags(MUST_COVER.filter((e) => e.topic === 'trail_ultra').map((e) => e.name)));
  }

  let researched = 0;
  for (const { event, edition, kind } of todo) {
    const skip = (reason: string) => skipped.push({ event: event.name, kind, reason });
    if (published.length >= MAX_STORIES) { skip(`run cap (${MAX_STORIES} stories)`); continue; }
    if (researched >= MAX_RESEARCH) { skip(`research cap (${MAX_RESEARCH} calls)`); continue; }
    researched++;
    // One edition failing never ends the run: the rest still go, and what it spent is still counted.
    try {
      const r = await d.research(event, edition, kind);
      if (!r) { skip('research failed'); continue; }
      if (kind === 'preview') {
        // An estimated date the race site doesn't confirm is not previewed (spec).
        if (r.confirmedStart ? r.confirmedStart !== edition.start : edition.status !== 'confirmed') {
          skip(`date not confirmed (${r.confirmedStart ?? 'unknown'})`);
          continue;
        }
      } else if (!r.resultsOfficial) { skip('no official results yet'); continue; }
      const candidates = await d.toCandidates(r, now);
      if (!candidates.length) { skip('no usable sources'); continue; }
      // A preview needs the race's own pages: search-fallback hits may be last year's preview.
      if (kind === 'preview' && !candidates.some((c) => r.raceHosts.includes(urlHost(c.url)))) { skip('no race-site source'); continue; }

      const year = edition.start.slice(0, 4);
      const base = storyDeps(candidates, {
        note: `${NOTE[kind]}\n\nResearch notes:\n${r.factSheet}`,
        headline: `${event.name} ${year} ${kind === 'preview' ? 'preview' : 'results'}`,
        // The sort still judges UK and importance; the topic is the race's.
        sort: async (c) => { const s = await sortItem(c); return { ...s, verdict: s.verdict && { ...s.verdict, topic: event.topic } }; },
      });
      const outDir = opts.outDir && `${opts.outDir}/${event.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${kind}`;
      const log = await d.runNews({
        now, dryRun, outDir, maxStories: 1, fillGaps: false,
        deps: {
          ...base,
          // A preview and a roundup of one race are the same event by design; the tags stop repeats.
          sameEvent: async () => ({ match: null, costUsd: 0 }),
          image: firstCandidateImage(candidates),
          social: (id) => socialPostForStory(id, d.social, { lane: 'race' }),
          socialCapReached: () => socialCapReached(d.social, 'race'),
          // planSocialRun names the news lane's cap; in this lane it is the race cap.
          socialSkip: (story, reason) => recordSocialSkip(story, reason === CAP_REACHED ? RACE_CAP_REACHED : reason, d.social),
        },
      });
      logs.push(log);
      for (const p of log.published) {
        published.push({ slug: p.slug, event: event.name, kind });
        if (dryRun) continue;
        // Untagged, the next run would write this edition again: say so loudly.
        const untagged = (why: string) => console.error(`RACE TAG FAILED: ${event.name} ${edition.start} ${kind}, story ${p.slug} is published but not tagged (${why}); tag it by hand or tomorrow's run may write it again`);
        await d.tag(p.slug, event.name, edition.start, kind).then((ok) => { if (!ok) untagged('that edition and kind is already tagged on another story'); }, (e) => untagged(errorText(e)));
        await d.push({ slug: p.slug, title: p.title }).catch((e) => console.warn(`race push failed for ${p.slug}: ${errorText(e)}`));
      }
      if (!log.published.length) skip(log.notPublished[0]?.reason ?? log.skipped[0]?.reason ?? 'not published');
    } catch (e) {
      if (e instanceof NewsRunError) logs.push(e.log);
      skip(`error: ${errorText(e)}`);
    }
  }
  return { published, skipped, logs };
}

/** New content for a rewritten story: the new paragraphs, with every old figure kept (in order) after the first. */
export function rewriteContent(oldContent: string, paragraphs: string[]): string {
  const figures = oldContent.match(/<figure[\s\S]*?<\/figure>/g) ?? [];
  const ps = paragraphs.map((p) => storyContent([p]));
  return [...ps.slice(0, 1), ...figures, ...ps.slice(1)].join('\n');
}

export interface RewriteDeps {
  raceTags: RaceDeps['raceTags'];
  research: RaceDeps['research'];
  toCandidates: RaceDeps['toCandidates'];
  runNews: typeof runNews;
  readDraft: (path: string) => Promise<Pick<StoryToPublish, 'slug' | 'title' | 'excerpt' | 'paragraphs'>>;
  oldContent: (storyId: number) => Promise<string>;
  update: (storyId: number, data: { title: string; excerpt: string; content: string }) => Promise<void>;
  /** The published story's slug (its notes candidate's URL). */
  storySlug: (storyId: number) => Promise<string>;
}

const liveRewriteDeps: RewriteDeps = {
  raceTags: liveDeps.raceTags,
  research: liveDeps.research,
  toCandidates: liveDeps.toCandidates,
  runNews,
  readDraft: async (path) => JSON.parse(await readFile(path, 'utf8')),
  oldContent: async (id) => (await prisma.news_stories.findUniqueOrThrow({ where: { id }, select: { content: true } })).content,
  update: async (id, data) => { await prisma.news_stories.update({ where: { id }, data }); },
  storySlug: async (id) => (await prisma.news_stories.findUniqueOrThrow({ where: { id }, select: { slug: true } })).slug,
};

/**
 * Stephen was at the race: his notes rewrite the published roundup in place (same slug, URL, photo
 * and race tags; no push, no social). The new story is written by a dry runNews, so nothing is
 * published or posted; only title, excerpt and content of the existing row change, and only when
 * not a dry run. Any failure stops with an error before the row is touched.
 */
export async function rewriteRoundup(opts: {
  now: Date; dryRun: boolean; event: MustCoverEvent; notes: string; outDir: string; deps?: Partial<RewriteDeps>;
}): Promise<{ storyId: number; title: string; excerpt: string; content: string; log: RunLog }> {
  const d: RewriteDeps = { ...liveRewriteDeps, ...opts.deps };
  const { now, event } = opts;
  if (!opts.notes.trim()) throw new Error('the notes are empty');
  const edition = nearestEdition(event, 'roundup', now);
  const tag = edition && (await d.raceTags([event.name])).find((t) => t.edition === edition.start && t.kind === 'roundup');
  if (!edition || !tag) throw new Error('no published roundup to rewrite');
  const r = await d.research(event, edition, 'roundup');
  if (!r) throw new Error('research failed');
  const candidates = await d.toCandidates(r, now);
  if (!candidates.length) throw new Error('no usable sources');
  // His notes are a source too, so the fact-check keeps his own observations.
  candidates.push({
    articleId: 0, url: `https://filmmyrun.com/news/${await d.storySlug(tag.storyId)}`, source: 'Film My Run (Stephen at the race)',
    title: `${event.name} ${edition.start.slice(0, 4)}: Stephen's notes`, pubDate: now, summary: '', text: opts.notes, imageUrl: null, photoCredit: null,
  });
  const base = storyDeps(candidates, {
    note: `${NOTE.roundup}\n\nResearch notes:\n${r.factSheet}\n\nStephen was there. His notes: ${opts.notes}`,
    headline: `${event.name} ${edition.start.slice(0, 4)} results`,
    sort: async (c) => { const s = await sortItem(c); return { ...s, verdict: s.verdict && { ...s.verdict, topic: event.topic } }; },
  });
  const log = await d.runNews({
    now, dryRun: true, outDir: opts.outDir, maxStories: 1, fillGaps: false,
    // recentSlugs: the story being rewritten is itself recent, and its title may come back.
    deps: { ...base, sameEvent: async () => ({ match: null, costUsd: 0 }), recentSlugs: async () => new Set(), image: firstCandidateImage(candidates) },
  });
  const slug = log.published[0]?.slug;
  if (!slug) throw new Error(`rewrite not written: ${log.notPublished[0]?.reason ?? log.skipped[0]?.reason ?? 'nothing published'}`);
  const draft = await d.readDraft(`${opts.outDir}/${slug}.json`);
  if (!draft.paragraphs?.length) throw new Error('rewrite has no paragraphs');
  const content = rewriteContent(await d.oldContent(tag.storyId), draft.paragraphs);
  const data = { title: draft.title, excerpt: draft.excerpt, content };
  if (!opts.dryRun) await d.update(tag.storyId, data);
  return { storyId: tag.storyId, ...data, log };
}
