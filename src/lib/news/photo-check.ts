import sharp from 'sharp';
import { completeTextWithImage, JUDGE_MODEL } from '@/lib/llm';
import type { Bundle } from './types';

/**
 * Does the photo fit the story? Sources sometimes put an unrelated stock picture on an article:
 * Run Ultra ran a woman finishing UTMB on James Gibson's Lake District round, and so did we
 * (23 Dec 2026). Only a clear mismatch is refused, since nearly every source photo is right and
 * no photo means no story. If the check itself fails, the photo is used.
 */
const prompt = (b: Bundle) => {
  const lead = b.items.find((i) => i.text) ?? b.items[0];
  return `You check photos for a running news site. This photo came from a source's report of the story below.

Story: ${b.headline}
Report: ${lead?.title ?? ''}
${(lead?.text ?? lead?.summary ?? '').slice(0, 2500)}

Nearly every photo we get is fine, and refusing a good one can cost us the story, so the bar for NO is high. Work out what the photo shows (read the banners, arches, bibs and logos), then whether someone who knows running would say "that's the wrong picture".

NO only if one of these is plain to see:
- The main person can't be anyone in the story: a sharp, close view of a woman when the story is only about a man (or the other way round), or a readable name that belongs to someone else.
- It shows a big, recognisable event that neither the story nor its runners have any link to, and of a different kind from what the story is about (a city marathon or a crowded finish line for a solo round of the fells).
- It has nothing to do with the story: another sport, a product advert, an unrelated object or place.

YES for everything else, including:
- the story's runner, or someone who could be them, at a different race: news sites use older photos all the time, so another race's name on a bib or banner is not a reason for NO when the runner could have run it;
- a past year's edition, the start, the landscape, the venue, officials, sponsors or the organiser's branding;
- a blurred or distant figure, or a general running photo;
- anything you aren't sure about.

Don't try to recognise anyone by their face. Don't check dates, clock times or results against the photo.

Reply in under 60 words: what the photo shows, then on the last line only "VERDICT: YES" or "VERDICT: NO".`;
};

export async function photoFits(photo: Buffer, b: Bundle, ask: typeof completeTextWithImage = completeTextWithImage): Promise<boolean> {
  try {
    // The whole frame, not our crop: a banner at the edge is often what gives a wrong photo away.
    const small = await sharp(photo).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const answer = await ask({
      prompt: prompt(b),
      imageUrl: `data:image/jpeg;base64,${small.toString('base64')}`,
      maxTokens: 2000, // the OpenRouter backup's reasoning counts against this
      model: JUDGE_MODEL,
    });
    const no = /VERDICT:\W*NO\b/i.test(answer);
    console.log(`photo check: ${no ? 'refused' : 'ok'} for "${b.headline}": ${answer.replace(/\s+/g, ' ').slice(0, 400)}`);
    return !no;
  } catch (e) {
    console.warn(`photo check failed, using the photo unchecked: ${(e as Error).message.split('\n')[0].slice(0, 200)}`);
    return true;
  }
}
