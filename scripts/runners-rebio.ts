// Rewords existing bios in place: updates `bio` only, by slug, after the same text checks a save runs
// (3-5 paragraphs, no em dash or semicolon, the 1 Dec 2026 style rules). Nothing else on the page changes.
// Facts are the session's job to keep: check them before running this.
//
// Run:   npx tsx --env-file=.env --tsconfig tsconfig.json scripts/runners-rebio.ts runners-work/rebio/batch.json [--dry-run]
// File:  [{ "slug": "jasmin-paris", "paragraphs": ["...", "..."] }]
import { readFile } from 'node:fs/promises';
import { prisma } from '@/lib/db';
import { ruleProblems } from '@/lib/news/rules';
import { bioStyleProblems } from '@/lib/runners/checks';
import { bioHtml } from '@/lib/runners/save';

export function rebioProblems(paragraphs: string[]): string[] {
  const body = paragraphs.map((p) => p.trim()).filter((p) => p && !p.startsWith('* '));
  const problems = body.length < 3 || body.length > 5 ? [`${body.length} paragraphs (3-5)`] : [];
  for (const p of ruleProblems({ title: 'x', excerpt: 'x', paragraphs }, [])) if (!/paragraphs \(3-6\)|no body/.test(p)) problems.push(p);
  return [...problems, ...bioStyleProblems(paragraphs)];
}

(async () => {
  const path = process.argv[2];
  const dry = process.argv.includes('--dry-run');
  if (!path) throw new Error('Usage: scripts/runners-rebio.ts <file.json> [--dry-run]');
  const items = JSON.parse(await readFile(path, 'utf8')) as { slug: string; paragraphs: string[] }[];
  let saved = 0;
  for (const { slug, paragraphs } of items) {
    const problems = rebioProblems(paragraphs);
    const exists = await prisma.runners.findUnique({ where: { slug }, select: { slug: true } });
    if (!exists) problems.push('no such runner');
    if (problems.length) { console.log(`SKIP ${slug}: ${problems.join('; ')}`); continue; }
    if (!dry) await prisma.runners.update({ where: { slug }, data: { bio: bioHtml(paragraphs) } });
    saved++;
    console.log(`${dry ? 'OK (dry run)' : 'SAVED'} ${slug}`);
  }
  console.log(`${saved} of ${items.length} ${dry ? 'would be saved' : 'saved'}`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e instanceof Error ? e.message : e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
