// A photo owner asks for their photo back: take it off the story and do our best to replace it.
// Run: npm run news:unimage <story id>
// Tries the story's other sources' photos, then a fresh search for coverage with one (never the
// same owner's). Their body figures go too, and their images are deleted from R2. No photo, no
// story (Stephen, 13 Dec 2026): with no replacement the story is taken down (status held).
// A Facebook/Instagram post already made with the photo is not touched: remove it by hand.
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { prisma } from '@/lib/db';
import { storyImage } from '@/lib/news/image';
import { moreCoverage } from '@/lib/news/search';
import { storyCandidates } from '@/lib/news/story';
import type { Bundle } from '@/lib/news/types';
import { ownerOf, sameOwner, stripOwnerFigures } from '@/lib/news/unimage';
import { getR2Client, r2Config } from '@/lib/r2';

const r2Delete = async (url: string) => {
  if (!url.startsWith(`${r2Config.publicUrl}/news/`)) return;
  await getR2Client().send(new DeleteObjectCommand({ Bucket: r2Config.bucketName, Key: url.slice(r2Config.publicUrl.length + 1) }));
};

(async () => {
  const id = Number(process.argv[2]);
  if (!Number.isInteger(id)) throw new Error('Usage: npm run news:unimage <story id>');
  const s = await prisma.news_stories.findUniqueOrThrow({ where: { id } });
  if (!s.image_url || !s.photo_credit) throw new Error(`Story ${id} has no credited photo to remove`);
  const owner = ownerOf(s.photo_credit);
  const when = s.published_at ?? new Date();
  const urls = ((s.sources ?? []) as { url: string }[]).map((x) => x.url);
  const b: Bundle = { key: s.slug, headline: s.title, items: await storyCandidates(urls, when), verdicts: [], alreadyCovered: false };
  const key = `${s.slug}-${Date.now().toString(36)}`; // a new key, so no cached copy of the old photo is served
  const others = () => ({ ...b, items: b.items.filter((c) => !sameOwner(c, owner)) });
  let img = await storyImage(others(), key);
  if (!img) {
    b.items.push(...(await moreCoverage(b, when)).items);
    img = await storyImage(others(), key);
  }
  const { content, removed } = stripOwnerFigures(s.content, owner);
  await prisma.news_stories.update({
    where: { id },
    data: img
      ? { image_url: img.url, photo_credit: img.credit, image_source_width: img.sourceWidth ?? null, content }
      : { status: 'held', held_reason: `photo removed at its owner's request (${s.photo_credit}); no replacement found`, image_url: null, photo_credit: null, image_source_width: null, content },
  });
  for (const u of [s.image_url, ...removed]) await r2Delete(u).catch((e) => console.warn(`R2 delete failed for ${u}: ${e}`));
  console.log(img
    ? `Story ${id}: ${s.photo_credit}'s photo replaced with ${img.credit}'s: ${img.url}`
    : `Story ${id}: no replacement photo found, so it is taken down (held). Add one with news:race-photos, then news:publish ${id}.`);
  if (removed.length) console.log(`Also removed ${removed.length} body photo(s) credited to ${s.photo_credit}.`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
