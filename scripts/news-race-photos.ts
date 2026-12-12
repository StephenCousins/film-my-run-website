// Swap a race story's photos for Stephen's own: first image (by name) = hero, the rest = body figures.
// Run: npm run news:race-photos -- <story id> <dir> [--credit "Centurion Running"] [--no-social]
// --credit: whose photos they are (default Film My Run); stamped on the hero, added to each body caption.
// captions.txt in <dir>: one line per body image, in order. Safe to re-run (same R2 keys, no duplicate figures).
// If the story's social post was skipped for a photo reason (or never made), posts it against the race allowance.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { prisma } from '@/lib/db';
import { stampImage } from '@/lib/news/image';
import { insertFigures, shouldPostAfterPhotos, triggerRacePost } from '@/lib/news/race/photos';
import { SOCIAL_CONFIG } from '@/lib/social/rules';
import { uploadToR2 } from '@/lib/r2';

(async () => {
  const id = Number(process.argv[2]);
  const dir = process.argv[3];
  if (!Number.isInteger(id) || !dir) throw new Error('Usage: npm run news:race-photos -- <story id> <dir> [--no-social]');
  const story = await prisma.news_stories.findUniqueOrThrow({ where: { id } });
  const files = (await readdir(dir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
  if (!files.length) throw new Error(`no images in ${dir}`);
  const ci = process.argv.indexOf('--credit');
  const credit = ci > 0 ? process.argv[ci + 1] : 'Film My Run';
  const captions = await readFile(join(dir, 'captions.txt'), 'utf8').then((t) => t.split('\n').map((l) => l.trim()), () => [] as string[]);

  const heroBuf = await readFile(join(dir, files[0]));
  const heroWidth = (await sharp(heroBuf).metadata()).width ?? 0;
  const heroUrl = await uploadToR2(`news/${story.slug}-hero-1.webp`, await stampImage(heroBuf, `Photo: ${credit}`), 'image/webp');

  const figures = [];
  for (const [i, f] of files.slice(1).entries()) {
    const buf = await sharp(await readFile(join(dir, f))).resize(1600, undefined, { withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    const url = await uploadToR2(`news/${story.slug}-photo-${i + 1}.webp`, buf, 'image/webp');
    figures.push({ url, alt: captions[i] || story.title, caption: [captions[i], `Photo: ${credit}`].filter(Boolean).join(' ') });
  }

  await prisma.news_stories.update({
    where: { id },
    data: { image_url: heroUrl, photo_credit: credit, image_source_width: heroWidth, content: insertFigures(story.content, figures) },
  });
  console.log(`Story ${id}: hero ${heroUrl} (${heroWidth}px), ${figures.length} body photo(s).`);

  const min = SOCIAL_CONFIG.minPhotoWidth;
  const row = await prisma.social_posts.findUnique({ where: { story_id: id } });
  if (process.argv.includes('--no-social')) console.log('--no-social: not posting.');
  else if (heroWidth < min) console.log(`Social will skip this hero: ${heroWidth}px wide, needs ${min}. Not posting.`);
  else if (!shouldPostAfterPhotos(row)) console.log(`Not posting: social row is ${row!.status}${row!.reason ? ` (${row!.reason})` : ''}.`);
  else { triggerRacePost(id); console.log('Social post workflow triggered (race allowance).'); }
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
