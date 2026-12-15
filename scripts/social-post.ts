// Post one published story to Facebook + Instagram now. CAP=none (default): past the one-a-day cap
// (Stephen's call). CAP=race: respect the story's own lane allowance (race stories: one a day).
// Run (needs the META_ secrets, so via the "Social post" workflow): npm run social:post -- <story id>
// A story already posted (posted/partial), or claimed by another run under 30 minutes ago, is refused;
// a skipped or failed row is cleared and retried. NOTE: a line the caption must also carry (e.g. a video plug).
import { prisma } from '@/lib/db';
import { socialPostForStory } from '@/lib/social/post';
import { socialRowRefusal } from '@/lib/social/rules';

(async () => {
  const id = Number(process.argv[2]);
  if (!Number.isInteger(id)) throw new Error('Usage: npm run social:post -- <story id>');
  const row = await prisma.social_posts.findUnique({ where: { story_id: id } });
  const refusal = socialRowRefusal(row, new Date());
  if (refusal) throw new Error(`story ${id}: ${refusal}`);
  if (row) await prisma.social_posts.delete({ where: { id: row.id } });
  const cap = process.env.CAP || 'none';
  if (cap !== 'none' && cap !== 'race') throw new Error(`CAP must be none or race, got '${cap}'`);
  const out = await socialPostForStory(id, {}, { ignoreCap: cap === 'none', note: process.env.NOTE || undefined });
  console.log(JSON.stringify(out));
  await prisma.$disconnect();
  if (out.status !== 'posted') process.exit(1);
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
