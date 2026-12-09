// Race coverage: a preview 2 days before, and a roundup after, every must-cover trail ultra.
//
// Run:   npm run news:race                          the editions due today (daily, on the server)
//        npm run news:race -- --event "Winter Downs 100" --kind preview   one edition now, whatever the day
//        [--dry-run]  writes the draft to news-dry-run/ and nothing to the database
//        --event X --kind roundup --notes <file>   Stephen was there: his notes rewrite the published roundup in place (no push, no social)
//        [--no-push]  no app push for what it publishes
// Needs: DATABASE_URL, OPENROUTER_API_KEY and the R2_* keys, as news:story.
import { prisma } from '@/lib/db';
import { errorText, newsRunRow } from '@/lib/news/run';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { MUST_COVER } from '@/lib/news/must-cover';
import { raceRunLog, rewriteRoundup, runRace } from '@/lib/news/race/run-race';
import type { RaceKind } from '@/lib/news/race/tags';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dryRun = args.includes('--dry-run');
const event = flag('--event');
const kind = flag('--kind') as RaceKind | undefined;
if (kind && kind !== 'preview' && kind !== 'roundup') { console.error('--kind is preview or roundup'); process.exit(1); }


const notesFile = flag('--notes');
if (notesFile && (!event || kind !== 'roundup')) { console.error('--notes needs --event and --kind roundup'); process.exit(1); }

async function rewrite(file: string) {
  const want = event!.toLowerCase();
  const ev = MUST_COVER.find((e) => e.name.toLowerCase() === want || e.aliases.some((a) => a.toLowerCase() === want));
  if (!ev) throw new Error(`${event} is not on the must-cover list`);
  const now = new Date();
  const outDir = `${dryRun ? 'news-dry-run' : tmpdir()}/rewrite-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  const r = await rewriteRoundup({ now, dryRun, event: ev, notes: (await readFile(file, 'utf8')).trim(), outDir });
  console.log(`${dryRun ? 'WOULD REWRITE' : 'REWRITTEN'}: story ${r.storyId}\nTitle: ${r.title}\nExcerpt: ${r.excerpt}\n${r.content.slice(0, 500)}`);
  console.log(`Cost: OpenRouter (paid) $${r.log.costUsd.toFixed(3)}, Claude API credit $${r.log.claudeCostUsd.toFixed(3)}`);
  await prisma.$disconnect();
  process.exit(0);
}

(async () => {
  if (notesFile) return rewrite(notesFile);
  const now = new Date();
  const outDir = dryRun ? `news-dry-run/race-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}` : undefined;
  const r = await runRace({ now, dryRun, event, kind, outDir, deps: args.includes('--no-push') ? { push: async () => {} } : {} });
  const log = raceRunLog(r.logs);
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
