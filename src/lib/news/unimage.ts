import { creditLine } from './image';
import type { Candidate } from './types';

/** The owner a stored credit names: "Photo: Jane / Run Ultra" and "Centurion Running" (news:race-photos) alike. */
export const ownerOf = (credit: string) => credit.replace(/^Photo:\s*/i, '').trim().toLowerCase();

/** Whether a source's photo would carry the same credit as the one being removed. */
export const sameOwner = (c: Candidate, owner: string) =>
  ownerOf(creditLine(c.photoCredit, c.source)) === owner;

/** The body figures credited to the owner taken out, and their image URLs (to delete from R2). */
export function stripOwnerFigures(content: string, owner: string): { content: string; removed: string[] } {
  const removed: string[] = [];
  const out = content.replace(/\n?<figure>(?:(?!<\/figure>)[\s\S])*<\/figure>/g, (fig) => {
    const cap = fig.match(/Photo: ([^<]*)<\/figcaption>/)?.[1];
    if (!cap || ownerOf(cap.replace(/&amp;/g, '&')) !== owner) return fig;
    const src = fig.match(/<img src="([^"]+)"/)?.[1];
    if (src) removed.push(src);
    return '';
  });
  return { content: out, removed };
}
