import { prisma } from '@/lib/db';
import { queueBreakingPush } from '@/lib/push/breaking-push';
import { socialCapReached, socialPostForStory } from '@/lib/social/post';
import { MUST_COVER, type Edition, type MustCoverEvent } from '../must-cover';
import { runNews } from '../run';
import { sortItem } from '../sort';
import { storyDeps } from '../story';
import type { Candidate, RunLog } from '../types';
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
};

/** Cost guard: published stories per run (the rest wait a day), and research calls (the slow, costly part). */
export const MAX_STORIES = 3;
export const MAX_RESEARCH = 5;

const NOTE: Record<RaceKind, string> = {
  preview: 'A preview: the race has not started. Name only runners on the entrant list.',
  roundup: 'A roundup from the official results.',
};

/** The edition `--event` means: the next start for a preview, the most recent finish for a roundup. */
function nearestEdition(e: MustCoverEvent, kind: RaceKind, now: Date): Edition | undefined {
  const after = e.editions.map((ed) => ({ ed, n: daysAfterEnd(now, ed) }));
  if (kind === 'roundup') return after.filter((x) => x.n >= 0).sort((a, b) => a.n - b.n)[0]?.ed;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
  return e.editions.filter((ed) => ed.start >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
}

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
        social: (id) => socialPostForStory(id, {}, { lane: 'race' }),
        socialCapReached: () => socialCapReached({}, 'race'),
      },
    });
    logs.push(log);
    for (const p of log.published) {
      published.push({ slug: p.slug, event: event.name, kind });
      if (dryRun) continue;
      // False when the daily run's own roundup tag got there first (run.ts): already covered either way.
      await d.tag(p.slug, event.name, edition.start, kind).catch((e) => console.warn(`race tag failed for ${p.slug}: ${(e as Error).message}`));
      await d.push({ slug: p.slug, title: p.title });
    }
    if (!log.published.length) skip(log.notPublished[0]?.reason ?? log.skipped[0]?.reason ?? 'not published');
  }
  return { published, skipped, logs };
}
