import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { photoFits } from './photo-check';
import type { Bundle } from './types';

const photo = readFileSync(new URL('./fixtures/photo.jpg', import.meta.url));
const b = { key: 'k', headline: 'James Gibson completes the Outlying Fells', items: [], verdicts: [], alreadyCovered: false } as Bundle;

describe('photoFits', () => {
  it('refuses only on a clear NO', async () => {
    expect(await photoFits(photo, b, async () => 'UTMB finish arch, story is a Lake District round.\nVERDICT: NO')).toBe(false);
    expect(await photoFits(photo, b, async () => 'Wrong race.\n**VERDICT:** NO')).toBe(false);
    expect(await photoFits(photo, b, async () => 'No crowds, no banners.\nVERDICT: YES')).toBe(true);
    expect(await photoFits(photo, b, async () => 'Not sure')).toBe(true);
    expect(await photoFits(photo, b, async () => '')).toBe(true);
  });
  it('uses the photo when the check itself fails', async () => {
    expect(await photoFits(photo, b, async () => { throw new Error('402'); })).toBe(true);
  });
  it('sends the story and the picture itself', async () => {
    const ask = vi.fn().mockResolvedValue('VERDICT: YES');
    await photoFits(photo, b, ask);
    expect(ask.mock.calls[0][0].prompt).toContain(b.headline);
    expect(ask.mock.calls[0][0].imageUrl).toMatch(/^data:image\/jpeg;base64,/);
  });
});
