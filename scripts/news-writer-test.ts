// Side by side: the last N published stories rewritten from their own sources by two writers.
// Run (needs DATABASE_URL + ANTHROPIC_CREDIT_API_KEY; the GitHub workflow "News writer test" has both):
//   npm run news:writer-test -- [--n 5] [--a claude-opus-5-5:medium] [--b claude-fable-5-2:high]
// Publishes nothing. Writes news-writer-test/stories.md (writers labelled X and Y, shuffled per
// story, for a blind read) and news-writer-test/key.md (which was which, and what each cost).
import { mkdirSync, writeFileSync } from 'node:fs';
import { prisma } from '@/lib/db';
import { claudeCreditSpentThisRun } from '@/lib/llm';
import { storyCandidates } from '@/lib/news/story';
import { writeStory } from '@/lib/news/write';

const args = process.argv.slice(2);
const flag = (name: string, d: string) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const n = Number(flag('--n', '5'));
const writers = [flag('--a', 'claude-opus-5-5:medium'), flag('--b', 'claude-fable-5-2:high')];

(async () => {
  process.env.NEWS_WRITER_STRICT = '1'; // a failed writer is an error here, not a quiet switch to the usual one
  const stories = await prisma.news_stories.findMany({ where: { status: 'published' }, orderBy: { published_at: 'desc' }, take: n });
  const out: string[] = ['# Writer test: read blind, pick X or Y for each story\n'];
  const key: string[] = ['# Key\n'];
  const cost: Record<string, number> = Object.fromEntries(writers.map((w) => [w, 0]));
  for (const s of stories) {
    const urls = ((s.sources ?? []) as { url: string }[]).map((x) => x.url);
    const when = s.published_at ?? new Date();
    const items = await storyCandidates(urls, when);
    const b = { key: s.slug, headline: s.title, items, verdicts: [], alreadyCovered: false, onDemand: true };
    const order = Math.random() < 0.5 ? writers : [...writers].reverse();
    out.push(`\n---\n\n## ${s.id}: ${s.title}\nSources: ${urls.join(', ')}\n`);
    key.push(`- Story ${s.id}: X = ${order[0]}, Y = ${order[1]}`);
    for (const [i, w] of order.entries()) {
      process.env.NEWS_WRITER = w;
      const before = claudeCreditSpentThisRun();
      const r = await writeStory(b as never, when).catch((e: Error) => ({ draft: null, refusal: `error: ${e.message}` }));
      cost[w] += claudeCreditSpentThisRun() - before;
      const label = i === 0 ? 'X' : 'Y';
      out.push(r.draft
        ? `### ${label}: ${r.draft.title}\n\n*${r.draft.excerpt}*\n\n${r.draft.paragraphs.join('\n\n')}\n`
        : `### ${label}: no draft (${r.refusal})\n`);
      console.log(`story ${s.id} ${w}: ${r.draft ? 'written' : r.refusal}`);
    }
  }
  key.push('', ...writers.map((w) => `- ${w}: $${cost[w].toFixed(3)} for ${stories.length} stories ($${(cost[w] / stories.length).toFixed(3)} each)`));
  mkdirSync('news-writer-test', { recursive: true });
  writeFileSync('news-writer-test/stories.md', out.join('\n'));
  writeFileSync('news-writer-test/key.md', key.join('\n'));
  console.log(key.join('\n'));
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
