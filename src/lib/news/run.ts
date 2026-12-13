import { mkdir, writeFile } from 'node:fs/promises';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { claudeCreditSpentThisRun, resetOpenRouterHealth, routesThisRun, setClaudeCreditBudget } from '@/lib/llm';
import { NEWS_CONFIG } from './config';
import { gatherCandidates } from './gather';
import { bundleImportance, groupItems } from './group';
import { storyImage } from './image';
import { isStale, pickBundles, slugBase, STORY_ESTIMATE_USD, uniqueSlug, withinCeiling } from './plan';
import { nearCopyPhrases, ruleProblems, tidyPunctuation } from './rules';
import { moreCoverage } from './search';
import { sameEventAs } from './same-event';
import { tagRaceStory, type RaceKind } from './race/tags';
import { daysAfterEnd } from './race/due';
import { gapBundle, gapsToFill, mentions, MUST_COVER, mustCoverFor, mustCoverNote } from './must-cover';
import { runnerCandidates, RUNNER_FILE_SOURCE } from '@/lib/runners/runner-file';
import { autoProfiles } from '@/lib/runners/auto';
import { isBorderline, passesSort, sortItem } from './sort';
import type { Bundle, Candidate, Draft, RunLog, StoryToPublish, Verdict } from './types';
import { checkFacts, writeStory, editStory, type Fix } from './write';
import { recordSocialSkip, socialCapReached, socialPostForStory } from '@/lib/social/post';
import { planSocialRun, type SocialChoice } from '@/lib/social/rules';

type Seen = { c: Candidate; v: Verdict | null; bundleKey?: string };

export interface RunDeps {
  gather: (now: Date) => Promise<Candidate[]>;
  sort: (c: Candidate) => ReturnType<typeof sortItem>;
  group: (items: { c: Candidate; v: Verdict }[], recent: string[]) => ReturnType<typeof groupItems>;
  write: (b: Bundle, now: Date, avoid?: string[], unsupported?: string[]) => ReturnType<typeof writeStory>;
  /** Puts right only what the checks flagged (editStory). */
  edit: (d: Draft, b: Bundle, fix: Fix) => Promise<{ draft: Draft | null; costUsd: number }>;
  /** Other sites' reports of the event, when its own source can't be read or stands alone. */
  more: (b: Bundle, now: Date, deep?: boolean) => Promise<{ items: Candidate[]; costUsd: number }>;
  /** Our runner files for the runners a bundle names (a source for writer and checker). */
  runnerFiles: (b: Bundle) => Promise<Candidate[]>;
  /** Runner pages for the people new stories name (runners/auto.ts). */
  autoProfiles: (names: string[], budgetUsd: number) => Promise<{ log: RunLog['profiles']; costUsd: number }>;
  check: (d: Draft, b: Bundle) => ReturnType<typeof checkFacts>;
  image: typeof storyImage;
  /** Tags a story as a race edition's preview/roundup (race job). False when already tagged. */
  tagRace: (storyId: number, event: string, edition: string, kind: RaceKind) => Promise<boolean>;
  /** Saves the story published; returns its id (the social step needs it). */
  publish: (s: StoryToPublish) => Promise<number | void>;
  /** The Facebook + Instagram post for a published story (src/lib/social). Never throws. */
  social: (storyId: number) => Promise<{ status: string; reason?: string | null; costUsd: number }>;
  /** The run's published stories as the social step needs them (photo, published_at, importance). */
  socialStories: (ids: number[]) => Promise<SocialChoice[]>;
  /** Has today's (UK day's) social post already gone out? */
  socialCapReached: () => Promise<boolean>;
  /** A skipped social_posts row for a story not being posted: no AI call, no card. Never throws. */
  socialSkip: (story: { id: number; slug: string }, reason: string) => Promise<{ status: string; reason?: string | null; costUsd: number }>;
  /** Saves the story unpublished with its reason; returns its id for `npm run news:publish <id>`. */
  hold: (s: StoryToPublish, reason: string) => Promise<number>;
  /** OpenRouter spend this month (the ceiling). */
  monthSpentUsd: (now: Date) => Promise<number>;
  /** Claude API key spend this month (its own budget, NEWS_CONFIG.claudeCreditMonthlyUsd). */
  claudeMonthSpentUsd: (now: Date) => Promise<number>;
  /** Titles from the last 14 days, published or held: what the grouper's alreadyCovered check must see. */
  recentHeadlines: (now: Date) => Promise<string[]>;
  /** Published stories from the last 14 days, for spotting a must-cover event with no story yet. */
  recentStories: (now: Date) => Promise<{ title: string; content?: string; createdAt: Date }[]>;
  takenSlugs: () => Promise<Set<string>>;
  /** Slugs of news_stories rows created in the last 14 days, used to catch a same-event duplicate before it publishes as -2. */
  recentSlugs: (now: Date) => Promise<Set<string>>;
  markSeen: (items: Seen[]) => Promise<void>;
  /**
   * Is this bundle the same event as one of these titles (recent stories, plus those published
   * earlier in this run)? The matching title, or null. Fails open: null if the check fails.
   */
  sameEvent: (b: Bundle, titles: string[]) => Promise<{ match: string | null; costUsd: number }>;
}

const esc = (p: string) => p.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);

/** The stored HTML for a story's paragraphs. */
export const storyContent = (paragraphs: string[]) => paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n');

async function saveStory(s: StoryToPublish, status: 'published' | 'held', heldReason: string | null): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const story = await tx.news_stories.create({ data: {
      slug: s.slug, title: s.title, excerpt: s.excerpt,
      content: storyContent(s.paragraphs),
      image_url: s.imageUrl, photo_credit: s.photoCredit, image_source_width: s.imageSourceWidth ?? null,
      source_url: s.sources[0]?.url ?? '', sources: s.sources as unknown as Prisma.InputJsonValue,
      topic: s.topic, is_uk: s.isUk, importance: s.importance, priority: 100 - s.importance * 10,
      status, held_reason: heldReason, published_at: status === 'published' ? new Date() : null,
    } });
    await tx.news_items.updateMany({ where: { article_id: { in: s.articleIds } }, data: { story_id: story.id } });
    return story.id;
  });
}

const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * What the news runs (and the monthly runner refresh) have spent on OpenRouter since the 1st of
 * this month, UTC: the monthly ceiling's figure. The Claude key's spend is claudeMonthSpentUsd.
 */
export async function monthSpentUsd(now: Date): Promise<number> {
  const r = await prisma.news_runs.aggregate({ _sum: { cost_usd: true }, where: { started_at: { gte: monthStart(now) } } });
  return r._sum.cost_usd ?? 0;
}

/** What they have spent on the Claude API key since the 1st, UTC (its $100 credit; the website's use isn't in here). */
export async function claudeMonthSpentUsd(now: Date): Promise<number> {
  const r = await prisma.news_runs.aggregate({ _sum: { claude_cost_usd: true }, where: { started_at: { gte: monthStart(now) } } });
  return r._sum.claude_cost_usd ?? 0;
}

const liveDeps: RunDeps = {
  gather: gatherCandidates,
  sort: (c) => sortItem(c), // Claude first (19 Nov 2026); Jev is no longer in the daily run
  group: (items, recent) => groupItems(items, recent),
  write: (b, now, avoid, unsupported) => writeStory(b, now, undefined, avoid, unsupported),
  edit: (d, b, fix) => editStory(d, b, fix),
  more: (b, now, deep) => moreCoverage(b, now, undefined, deep ? 6 : 3, deep),
  runnerFiles: (b) => runnerCandidates(b),
  autoProfiles: (names, budget) => autoProfiles(names, budget),
  check: (d, b) => checkFacts(d, b),
  image: storyImage,
  publish: (s) => saveStory(s, 'published', null),
  tagRace: (id, event, edition, kind) => tagRaceStory(id, event, edition, kind),
  social: (storyId) => socialPostForStory(storyId),
  socialStories: (ids) => prisma.news_stories.findMany({
    where: { id: { in: ids }, status: 'published' },
    select: { id: true, slug: true, importance: true, published_at: true, image_url: true, photo_credit: true, image_source_width: true },
  }),
  socialCapReached: () => socialCapReached(),
  socialSkip: (story, reason) => recordSocialSkip(story, reason),
  hold: (s, reason) => saveStory(s, 'held', reason),
  monthSpentUsd,
  claudeMonthSpentUsd,
  recentHeadlines: async (now) => (await prisma.news_stories.findMany({ where: { status: { in: ['published', 'held'] }, created_at: { gte: new Date(now.getTime() - NEWS_CONFIG.windowDays * 86_400_000) } }, select: { title: true } })).map((s) => s.title),
  recentStories: async (now) => (await prisma.news_stories.findMany({ where: { status: 'published', created_at: { gte: new Date(now.getTime() - NEWS_CONFIG.windowDays * 86_400_000) } }, select: { title: true, content: true, created_at: true } })).map((s) => ({ title: s.title, content: s.content, createdAt: s.created_at })),
  takenSlugs: async () => new Set((await prisma.news_stories.findMany({ select: { slug: true } })).map((s) => s.slug)),
  recentSlugs: async (now) => new Set((await prisma.news_stories.findMany({ where: { created_at: { gte: new Date(now.getTime() - NEWS_CONFIG.windowDays * 86_400_000) } }, select: { slug: true } })).map((s) => s.slug)),
  markSeen: async (items) => {
    for (const { c, v, bundleKey } of items) {
      if (c.articleId <= 0) continue; // a page found on the web or handed in, not a feed item
      const verdict = (v ?? undefined) as Prisma.InputJsonValue | undefined;
      await prisma.news_items.upsert({ where: { article_id: c.articleId }, update: { verdict, bundle_key: bundleKey }, create: { article_id: c.articleId, url: c.url, source: c.source, verdict, bundle_key: bundleKey } });
    }
  },
  sameEvent: (b, titles) => sameEventAs(b, titles),
};

/** A dry run keeps its images next to its stories instead of uploading them. */
const saveLocally = (dir: string) => async (key: string, body: Buffer) => {
  const file = `${dir}/${key.split('/').pop()}`;
  await writeFile(file, body);
  return file;
};

/** An error's message, cut to 300 characters for the log and the email. */
export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.length > 300 ? `${m.slice(0, 300)}…` : m;
}

/** Thrown when a run fails partway; `log` holds what was done and spent before the failure. */
export class NewsRunError extends Error {
  constructor(readonly cause: unknown, readonly log: RunLog) {
    super(errorText(cause));
  }
}

/**
 * The news_runs row for a finished run, or a failed one (`e`: the error; a NewsRunError carries
 * what was spent before it failed). cost_usd is OpenRouter (the ceiling), claude_cost_usd the
 * Claude API key (its own credit). `summary` adds to the row's summary (e.g. onDemand).
 */
export function newsRunRow(dryRun: boolean, r: { log: RunLog } | { error: unknown }, summary: Record<string, unknown> = {}) {
  if ('log' in r) return { dry_run: dryRun, cost_usd: r.log.costUsd, claude_cost_usd: r.log.claudeCostUsd, summary: { ...r.log, ...summary } as Prisma.InputJsonValue };
  const log = r.error instanceof NewsRunError ? r.error.log : null;
  return { dry_run: dryRun, cost_usd: log?.costUsd ?? 0, claude_cost_usd: log?.claudeCostUsd ?? 0, summary: { error: errorText(r.error), ...summary } as Prisma.InputJsonValue };
}

/** fillGaps: false for the race job, whose run is one race edition and nothing else (default true). */
type RunOpts ={ now: Date; dryRun: boolean; outDir?: string; deps?: Partial<RunDeps>; maxStories?: number; fillGaps?: boolean };

export async function runNews(opts: RunOpts): Promise<RunLog> {
  // Every run starts with OpenRouter and the Claude key switched on and the run's Claude
  // spend at 0, whatever happened in the last one (llm.ts).
  resetOpenRouterHealth();
  const log: RunLog = { dryRun: opts.dryRun, itemsSeen: 0, sortedOut: [], borderline: [], ungrouped: [], skipped: [], notPublished: [], published: [], costUsd: 0, claudeCostUsd: 0, stoppedByCeiling: false, profiles: [] };
  try {
    return await run(log, opts);
  } catch (e) {
    throw new NewsRunError(e, log);
  } finally {
    // The Claude key's spend is added up in llm.ts, not passed back through each call.
    log.claudeCostUsd = claudeCreditSpentThisRun();
    log.routes = routesThisRun();
  }
}

/**
 * Start the Claude key's monthly budget for a run (NEWS_CONFIG.claudeCreditMonthlyUsd):
 * what earlier runs this month spent on it. If that can't be read, the key runs ungated
 * by the budget; Anthropic's own "credit used up" still switches it off (llm.ts).
 */
export async function startClaudeCreditBudget(spent: () => Promise<number>): Promise<number | undefined> {
  const before = await spent().catch((e) => { console.warn(`Claude credit month-to-date unreadable (${errorText(e)}), no budget check this run`); return undefined; });
  if (before !== undefined) setClaudeCreditBudget(before, NEWS_CONFIG.claudeCreditMonthlyUsd);
  return before;
}

async function run(log: RunLog, { now, dryRun, outDir, deps = {}, maxStories, fillGaps = true }: RunOpts): Promise<RunLog> {
  const d: RunDeps = { ...liveDeps, ...deps };
  log.claudeMonthBeforeUsd = await startClaudeCreditBudget(() => d.claudeMonthSpentUsd(now));
  const markSeen = (items: Seen[]) => (dryRun || items.length === 0 ? Promise.resolve() : d.markSeen(items));
  const save = async (name: string, data: unknown) => { if (outDir) await writeFile(`${outDir}/${name}`, JSON.stringify(data, null, 2)); };
  if (outDir) await mkdir(outDir, { recursive: true });

  const candidates = await d.gather(now);
  log.itemsSeen = candidates.length;
  const sorted: Seen[] = [];
  for (const c of candidates) {
    const { verdict, costUsd } = await d.sort(c);
    log.costUsd += costUsd;
    sorted.push({ c, v: verdict });
    if (isBorderline(verdict)) log.borderline.push({ url: c.url, confidence: verdict!.confidence });
    else if (!passesSort(verdict)) log.sortedOut.push({ url: c.url, type: verdict?.type ?? 'other', confidence: verdict?.confidence ?? 0 });
  }
  const passed = sorted.filter((s): s is { c: Candidate; v: Verdict } => passesSort(s.v));
  const recentHeadlines = await d.recentHeadlines(now);
  const grouped = await d.group(passed, recentHeadlines);
  log.costUsd += grouped.costUsd;

  // Anything not decided this run stays unseen, so tomorrow's run looks at it again:
  // items the grouper left out, and bundles over the cap, under the minimum or past the ceiling.
  const inBundle = new Set(grouped.bundles.flatMap((b) => b.items.map((i) => i.articleId)));
  for (const { c } of passed) if (!inBundle.has(c.articleId)) log.ungrouped.push({ url: c.url, title: c.title });
  // A race on the must-cover list (must-cover.ts): first in line, outside the cap, never stale.
  for (const b of grouped.bundles) {
    const e = mustCoverFor(b, now);
    // A note the bundle came with (race brief, news:story --note) is kept after the must-cover one.
    if (e) { b.mustCover = e.name; b.note = [mustCoverNote(e), b.note].filter(Boolean).join('\n\n'); }
  }
  const bundleSeen = (b: Bundle): Seen[] => b.items.map((c, i) => ({ c, v: b.verdicts[i] ?? null, bundleKey: b.key }));
  // A reference-only source (Marathon Investigation) can back up a story, never lead one.
  const referenceOnly = (b: Bundle) => b.items.every((i) => NEWS_CONFIG.referenceOnlySources.includes(i.source));
  for (const b of grouped.bundles.filter(referenceOnly)) {
    log.skipped.push({ headline: b.headline, reason: 'reference-only source' });
    b.alreadyCovered = true; // out of the running, and marked seen below
  }
  // Waited too long (isStale): dropped for good, so it isn't looked at again tomorrow.
  for (const b of grouped.bundles.filter((x) => !x.alreadyCovered && isStale(x, now))) {
    log.skipped.push({ headline: b.headline, reason: 'too old' });
    b.alreadyCovered = true;
    b.stale = true;
  }
  const covered = grouped.bundles.filter((b) => b.alreadyCovered);
  for (const b of covered) if (!referenceOnly(b) && !b.stale) log.skipped.push({ headline: b.headline, reason: 'already covered' });
  await markSeen([...sorted.filter((s) => !passesSort(s.v)), ...covered.flatMap(bundleSeen)]);

  // maxStories: a one-off larger run (the launch fill); the daily cap otherwise.
  const cap = maxStories ?? NEWS_CONFIG.maxStoriesPerRun;
  const { picked, passedOver } = pickBundles(grouped.bundles, cap, now);
  // The cap, or under NEWS_CONFIG.minImportance: each says which (scripts/news-daily.ts prints them).
  for (const { bundle, reason } of passedOver) log.skipped.push({ headline: bundle.headline, reason });

  // A must-cover race that finished a few days ago with nothing published: go and find it.
  for (const { event, edition } of fillGaps ? gapsToFill(now, await d.recentStories(now)) : []) {
    if (picked.some((b) => b.mustCover === event.name)) continue;
    picked.push(gapBundle(event, edition));
  }

  const taken = await d.takenSlugs();
  const recentSlugs = await d.recentSlugs(now);
  // The ceiling counts OpenRouter only: every costUsd below is OpenRouter's (llm.ts).
  const monthBefore = await d.monthSpentUsd(now);
  const people: string[] = [];
  const publishedIds: number[] = [];
  /** Stories this run tagged as a race roundup: they post in the race lane, outside the news plan. */
  const raceRoundups = new Map<number, string>();
  // Titles this run has published (or, on a dry run, would have): the same-event check below
  // compares each later story with them as well as with the last 14 days' stories.
  const publishedThisRun: string[] = [];
  // Stories this run has published so far. The gap list above was made before any of them existed,
  // so a gap bundle (picked last) checks them too: a feed story on the race whose headline missed
  // its name otherwise gets a second story from the gap-filler (Shanghai Marathon, 7 Dec 2026).
  const publishedNow: { title: string; content: string }[] = [];
  // The run's top story is written by NEWS_CONFIG.topStoryWriter (NEWS_WRITER, llm.ts).
  // NEWS_TOP_STORY_WRITER overrides it without a deploy; set it empty to switch it off.
  const topWriter = process.env.NEWS_TOP_STORY_WRITER ?? NEWS_CONFIG.topStoryWriter;
  const top = picked.reduce<Bundle | null>((a, x) => (!a || bundleImportance(x) > bundleImportance(a) ? x : a), null);
  for (const b of picked) {
    if (b === top && topWriter) process.env.NEWS_WRITER = topWriter;
    else delete process.env.NEWS_WRITER;
    const gapEvent = b.key.startsWith('must-cover-') && b.items.length === 0 ? MUST_COVER.find((e) => e.name === b.mustCover) : undefined;
    if (gapEvent && publishedNow.some((s) => mentions(gapEvent, `${s.title}\n${s.content}`))) {
      log.skipped.push({ headline: b.headline, reason: 'already covered' });
      continue;
    }
    if (log.stoppedByCeiling || !withinCeiling(monthBefore + log.costUsd, STORY_ESTIMATE_USD)) {
      log.stoppedByCeiling = true;
      log.skipped.push({ headline: b.headline, reason: 'monthly ceiling' });
      continue;
    }
    let story: StoryToPublish | null = null;
    try {
      await markSeen(bundleSeen(b));
      // The same event as a recent story, or as one this run has just published? The grouper can
      // split one event in two (7 Dec 2026: two stories on Cheptegei's Shanghai Marathon win a
      // minute apart, with different titles, so the slug check below missed it). One short, cheap
      // question before the costly writing; if it fails, the story goes ahead.
      const same = await d.sameEvent(b, [...recentHeadlines, ...publishedThisRun]);
      log.costUsd += same.costUsd;
      if (same.match) {
        log.notPublished.push({ headline: b.headline, reason: `same event as: ${same.match}` });
        continue;
      }
      // Our own runner files first: facts the writer can use without a web search.
      b.items.push(...(await d.runnerFiles(b).catch((e) => { console.error('runnerFiles failed:', e); return []; })));
      // Its own source unreadable or alone, or an important story (deep research: more coverage,
      // results pages, race reports): look for other sites' reports first (after markSeen, so web
      // finds, articleId 0, are never recorded as feed items).
      const deep = bundleImportance(b) >= NEWS_CONFIG.deepResearchImportance;
      const ranMore = deep || b.items.filter((i) => i.text && i.source !== RUNNER_FILE_SOURCE).length < 2;
      if (ranMore) {
        const more = await d.more(b, now, deep);
        log.costUsd += more.costUsd;
        b.items.push(...more.items);
      }
      const w = await d.write(b, now);
      log.costUsd += w.costUsd;
      if (!w.draft) { log.notPublished.push({ headline: b.headline, reason: w.refusal ?? 'no draft' }); continue; }
      const slug = uniqueSlug(w.draft.title, taken);
      taken.add(slug);
      const lead = b.verdicts.reduce((a, v) => (v.importance > a.importance ? v : a), b.verdicts[0]);
      story = {
        ...w.draft, slug, topic: lead.topic, isUk: b.verdicts.some((v) => v.isUk), importance: bundleImportance(b),
        sources: b.items.filter((i) => i.source !== RUNNER_FILE_SOURCE).map((i) => ({ site: i.source, url: i.url })), imageUrl: null, photoCredit: null,
        bundleKey: b.key, articleIds: b.items.map((i) => i.articleId).filter((id) => id > 0),
      };
      if (recentSlugs.has(slugBase(w.draft.title))) {
        // The same event slugged again within the window: a duplicate, not a fresh -2 story.
        log.notPublished.push({ headline: b.headline, reason: 'duplicate of a recent story' });
        continue;
      }
      // Every picked story is published or not; none is held for review (Stephen, 27 Sep
      // 2026). What the checks flag gets put right: punctuation in code, then up to
      // NEWS_CONFIG.fixRounds of edits. A fact nobody can find is first looked for (more
      // coverage), then taken out or corrected, and in the last round kept with an asterisk
      // and "Film My Run could not verify this information" if the story needs it.
      // Our own bio reusing its own words is not a near-copy; the fact-checker (which
      // reads the whole bundle) still sees the runner file.
      const texts = () => b.items.filter((i) => i.source !== RUNNER_FILE_SOURCE).map((i) => i.text ?? '');
      const names = () => b.items.filter((i) => i.source !== RUNNER_FILE_SOURCE).map((i) => i.source);
      let draft = tidyPunctuation(w.draft);
      let reason: string | null = null;
      let searched = b.items.filter((i) => i.text && i.source !== RUNNER_FILE_SOURCE).length >= 2 ? false : true; // `more` already ran above
      for (let round = 0; ; round++) {
        const last = round >= NEWS_CONFIG.fixRounds;
        const problems = ruleProblems(draft, texts(), names());
        if (problems.length) {
          if (last) { reason = problems.join(', '); break; }
          const phrases = problems.includes('near-copy of a source') ? nearCopyPhrases(draft, texts()) : [];
          const e = await d.edit(draft, b, { problems: problems.filter((p) => p !== 'near-copy of a source'), phrases });
          log.costUsd += e.costUsd;
          if (e.draft) draft = tidyPunctuation(e.draft);
          continue;
        }
        const c = await d.check(draft, b);
        log.costUsd += c.costUsd;
        if (c.ok) break;
        if (c.unsupported.includes('checker reply unreadable')) { if (last) { reason = 'the fact-check could not be read'; break; } continue; }
        if (!searched) {
          // Verify first: other sites' reports may carry what the checker couldn't find.
          searched = true;
          const more = await d.more(b, now);
          log.costUsd += more.costUsd;
          if (more.items.length) { b.items.push(...more.items); continue; }
        }
        if (last) {
          const e = await d.edit(draft, b, { mark: c.unsupported });
          log.costUsd += e.costUsd;
          if (e.draft && ruleProblems(e.draft, texts(), names()).length === 0) { draft = tidyPunctuation(e.draft); break; }
          reason = `unsupported: ${c.unsupported.join('; ')}`;
          break;
        }
        const e = await d.edit(draft, b, { unsupported: c.unsupported });
        log.costUsd += e.costUsd;
        if (e.draft) draft = tidyPunctuation(e.draft);
      }
      Object.assign(story, draft, { sources: b.items.filter((i) => i.source !== RUNNER_FILE_SOURCE).map((i) => ({ site: i.source, url: i.url })) });
      if (reason) {
        log.notPublished.push({ headline: b.headline, reason });
        await save(`${slug}.not-published.json`, { reason, story });
        continue;
      }
      // No photo, no story (Stephen, 13 Dec 2026): any source's photo, credited, else one more
      // search for coverage that carries one, else the story isn't published.
      const findImage = () => !dryRun ? d.image(b, slug) : outDir ? d.image(b, slug, { upload: saveLocally(outDir) }) : Promise.resolve(undefined);
      let img = await findImage();
      if (img === null && !searched) {
        const more = await d.more(b, now);
        log.costUsd += more.costUsd;
        b.items.push(...more.items);
        if (more.items.length) img = await findImage();
      }
      if (img === null) {
        // Held, not dropped: the web search can't see fresh Instagram posts, but Stephen can. A photo
        // added by hand (news:race-photos, credited) and news:publish puts it out.
        const heldId = dryRun ? null : await d.hold(story, 'no photo');
        log.notPublished.push({ headline: b.headline, reason: heldId ? `no photo (held as story ${heldId}: add one with news:race-photos, then news:publish)` : 'no photo' });
        await save(`${slug}.not-published.json`, { reason: 'no photo', story });
        continue;
      }
      story.imageUrl = img?.url || null;
      story.photoCredit = img?.credit ?? null;
      story.imageSourceWidth = img?.sourceWidth ?? null;
      if (!dryRun) {
        const storyId = await d.publish(story);
        if (typeof storyId === 'number') {
          publishedIds.push(storyId); // the social step, after the loop
          // A results story on a must-cover ultra counts as that edition's roundup, so the race job
          // writes no second one. Tagged before the social step so it posts in the race lane.
          const ult = MUST_COVER.find((e) => e.name === b.mustCover && e.topic === 'trail_ultra');
          const ed = ult?.editions.find((x) => { const n = daysAfterEnd(now, x); return n >= 0 && n <= 7; });
          if (ult && ed && await d.tagRace(storyId, ult.name, ed.start, 'roundup').catch((e) => { console.warn(`race tag failed for story ${storyId}: ${errorText(e)}`); return false; }))
            raceRoundups.set(storyId, slug);
        }
      }
      await save(`${slug}.json`, story);
      log.published.push({ slug, title: story.title });
      publishedThisRun.push(story.title);
      publishedNow.push({ title: story.title, content: [story.excerpt, ...story.paragraphs].join('\n') });
      people.push(...(story.people ?? []));
    } catch (e) {
      log.notPublished.push({ headline: b.headline, reason: `error: ${errorText(e)}` });
    }
  }
  delete process.env.NEWS_WRITER;
  // Facebook + Instagram (src/lib/social), once all the run's stories are out: at most one
  // post, the newest story with a usable photo, and only if today's post hasn't gone out
  // already. The others get a skipped row saying why, at no cost. A run with no suitable
  // story posts nothing, and that's fine. Never on a dry run (nothing published), and it
  // never throws into the run.
  if (!dryRun && publishedIds.length) {
    const failed = (e: unknown) => ({ status: 'failed', reason: `error: ${errorText(e)}`, costUsd: 0 });
    try {
      // A tagged roundup goes straight to social, which takes the race lane (and its cap) from race_kind.
      for (const [id, slug] of raceRoundups) {
        const s = await d.social(id).catch(failed);
        log.costUsd += s.costUsd;
        (log.social ??= []).push({ slug, status: s.status, reason: s.reason ?? null });
      }
      const newsIds = publishedIds.filter((id) => !raceRoundups.has(id));
      const plan = newsIds.length ? planSocialRun(await d.socialStories(newsIds), await d.socialCapReached()) : { post: null, skip: [] };
      if (plan.post) {
        const s = await d.social(plan.post.id).catch(failed);
        log.costUsd += s.costUsd; // OpenRouter only; Claude key spend is in claudeCreditSpentThisRun()
        (log.social ??= []).push({ slug: plan.post.slug, status: s.status, reason: s.reason ?? null });
      }
      for (const { story, reason } of plan.skip) {
        const s = await d.socialSkip(story, reason).catch(failed);
        (log.social ??= []).push({ slug: story.slug, status: s.status, reason: s.reason ?? null });
      }
    } catch (e) {
      (log.social ??= []).push({ slug: '(social step)', status: 'failed', reason: `error: ${errorText(e)}` });
    }
  }

  // Pages for the runners today's stories are about who have none yet. Never on a dry run.
  if (!dryRun && people.length) {
    // What's left of the ceiling: OpenRouter only (log.costUsd), Claude key spend isn't in it.
    const budget = NEWS_CONFIG.monthlyCeilingGbp * NEWS_CONFIG.usdPerGbp - (monthBefore + log.costUsd);
    const p = await d.autoProfiles(people, budget).catch((e) => ({ log: [{ name: people.join(', '), reason: `error: ${errorText(e)}` }], costUsd: 0 }));
    log.profiles.push(...p.log);
    log.costUsd += p.costUsd;
  }

  await save('log.json', log);
  return log;
}
