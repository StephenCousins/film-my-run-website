// Race coverage: a preview 2 days before, and a roundup after, every must-cover trail ultra.
//
// Run:   npm run news:race                          the editions due today (daily, on the server)
//        npm run news:race -- --event "Winter Downs 100" --kind preview   one edition now, whatever the day
//        [--dry-run]  writes the draft to news-dry-run/ and nothing to the database
//        [--no-push]  no app push for what it publishes
// Needs: DATABASE_URL, OPENROUTER_API_KEY and the R2_* keys, as news:story.
import { prisma } from '@/lib/db';
import { errorText, newsRunRow } from '@/lib/news/run';
import { runRace } from '@/lib/news/race/run-race';
import type { RaceKind } from '@/lib/news/race/tags';
import type { RunLog } from '@/lib/news/types';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dryRun = args.includes('--dry-run');
const event = flag('--event');
const kind = flag('--kind') as RaceKind | undefined;
if (kind && kind !== 'preview' && kind !== 'roundup') { console.error('--kind is preview or roundup'); process.exit(1); }

const sum = (logs: RunLog[]): RunLog | undefined => logs.length ? {
  ...logs[0],
  published: logs.flatMap((l) => l.published), notPublished: logs.flatMap((l) => l.notPublished), skipped: logs.flatMap((l) => l.skipped),
  costUsd: logs.reduce((a, l) => a + l.costUsd, 0), claudeCostUsd: logs.reduce((a, l) => a + l.claudeCostUsd, 0),
} : undefined;

(async () => {
  const now = new Date();
  const outDir = dryRun ? `news-dry-run/race-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}` : undefined;
  const r = await runRace({ now, dryRun, event, kind, outDir, deps: args.includes('--no-push') ? { push: async () => {} } : {} });
  const log = sum(r.logs);
  // A dry run writes nothing to the database, not even its news_runs row.
  // A day with nothing due still leaves its row, so the server log shows the job ran.
  if (!dryRun) await prisma.news_runs.create({ data: log ? newsRunRow(false, { log }, { race: true, raceSkipped: r.skipped }) : { dry_run: false, summary: { race: true, raceSkipped: r.skipped } } });
  for (const p of r.published) console.log(dryRun ? `WOULD PUBLISH: ${p.event} ${p.kind}: ${p.slug} (draft in ${outDir})` : `PUBLISHED: https://filmmyrun.com/news/${p.slug} (${p.event} ${p.kind}, push queued unless --no-push)`);
  for (const s of r.skipped) console.log(`SKIPPED: ${s.event} ${s.kind}: ${s.reason}`);
  if (log) console.log(`Cost: OpenRouter (paid) $${log.costUsd.toFixed(3)}, Claude API credit $${log.claudeCostUsd.toFixed(3)}`);
  await prisma.$disconnect();
  process.exit(0);
})().catch(async (e) => {
  console.error(`FAILED: ${errorText(e)}`);
  if (!dryRun) await prisma.news_runs.create({ data: newsRunRow(false, { error: e }, { race: true }) }).catch(() => {});
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
