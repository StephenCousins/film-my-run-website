import { describe, expect, it } from 'vitest';
import { ownerOf, sameOwner, stripOwnerFigures } from './unimage';
import type { Candidate } from './types';

const c = (source: string, photoCredit: string | null) => ({ source, photoCredit }) as Candidate;

describe('news:unimage helpers', () => {
  it('matches the owner whatever form the credit was stored in', () => {
    expect(ownerOf('Photo: Run Ultra')).toBe('run ultra');
    expect(ownerOf('Centurion Running')).toBe('centurion running');
    expect(sameOwner(c('Run Ultra', null), ownerOf('Photo: Run Ultra'))).toBe(true);
    expect(sameOwner(c('Run Ultra', 'Jane Smith'), ownerOf('Photo: Jane Smith / Run Ultra'))).toBe(true);
    expect(sameOwner(c('iRunFar', null), ownerOf('Photo: Run Ultra'))).toBe(false);
  });
  it("takes out only the owner's body figures", () => {
    const html = '<p>One.</p>\n<figure><img src="https://r2/a.webp" alt="x" /><figcaption>Start. Photo: Centurion Running</figcaption></figure>\n<figure><img src="https://r2/b.webp" alt="y" /><figcaption>Photo: Film My Run</figcaption></figure><p>Two.</p>';
    const r = stripOwnerFigures(html, 'centurion running');
    expect(r.removed).toEqual(['https://r2/a.webp']);
    expect(r.content).toBe('<p>One.</p>\n<figure><img src="https://r2/b.webp" alt="y" /><figcaption>Photo: Film My Run</figcaption></figure><p>Two.</p>');
  });
});
