// Post one published story to Facebook + Instagram now, past the one-a-day cap (Stephen's call).
// Run (needs the META_ secrets, so via the "Social post" workflow): npm run social:post -- <story id>
// A story already posted (posted/partial) is refused; a skipped or failed row is cleared and retried.
import { prisma } from '@/lib/db';
import { socialPostForStory } from '@/lib/social/post';

(async () => {
  const id = Number(process.argv[2]);
  if (!Number.isInteger(id)) throw new Error('Usage: npm run social:post -- <story id>');
  const row = await prisma.social_posts.findUnique({ where: { story_id: id } });
  if (row && ['posted', 'partial'].includes(row.status)) throw new Error(`story ${id} already went out (${row.status})`);
  if (row) await prisma.social_posts.delete({ where: { id: row.id } });
  const out = await socialPostForStory(id, { postedSince: async () => 0 });
  console.log(JSON.stringify(out));
  await prisma.$disconnect();
  if (out.status !== 'posted') process.exit(1);
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
