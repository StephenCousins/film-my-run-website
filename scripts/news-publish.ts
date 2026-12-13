// Publish a held news story by hand, with a photo from one of its sources (credited).
// Run: npm run news:publish <story id>
// No photo, no story (Stephen, 13 Dec 2026): if no source has a usable photo this refuses;
// find one (any photo, credited) and run news:race-photos -- <id> <dir> --credit "<owner>" first.
import { prisma } from '@/lib/db';
import { storyImage } from '@/lib/news/image';
import { storyCandidates } from '@/lib/news/story';
import { socialPostForStory } from '@/lib/social/post';

(async () => {
  const id = Number(process.argv[2]);
  if (!Number.isInteger(id)) throw new Error('Usage: npm run news:publish <story id>');
  const s = await prisma.news_stories.findUniqueOrThrow({ where: { id } });
  if (s.status !== 'held') throw new Error(`Story ${id} is ${s.status}, not held`);
  if (!(s.image_url && s.photo_credit) && s.held_reason?.startsWith('photo removed'))
    throw new Error(`Story ${id} lost its photo to an owner's request: add another with news:race-photos first`);
  const urls = ((s.sources ?? []) as { url: string }[]).map((x) => x.url);
  const img = s.image_url && s.photo_credit
    ? { url: s.image_url, credit: s.photo_credit, sourceWidth: s.image_source_width }
    : await storyImage({ key: s.slug, headline: s.title, items: await storyCandidates(urls, new Date()), verdicts: [], alreadyCovered: false }, s.slug);
  if (!img) throw new Error(`Story ${id} has no usable photo in its sources: add one with news:race-photos, then re-run`);
  await prisma.news_stories.update({ where: { id }, data: { status: 'published', published_at: new Date(), image_url: img.url, photo_credit: img.credit, image_source_width: img.sourceWidth ?? null, held_reason: null } });
  console.log(`Published story ${id}: https://filmmyrun.com/news/${s.slug}`);
  // Facebook + Instagram (src/lib/social); never throws.
  const social = await socialPostForStory(id);
  console.log(`Social post: ${social.status}${social.reason ? ` (${social.reason})` : ''}`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
