import { describe, expect, it } from 'vitest';
import { profileProblems } from './checks';
import type { RunnerFile } from './types';

const base = (over: Partial<RunnerFile> = {}): RunnerFile => ({
  slug: 'ann-trason', name: 'Ann Trason', aliases: [], nationality: 'US', sex: 'F', birthYear: 1960,
  disciplines: ['trail_ultra'], era: 'historic', utmb: null,
  texts: [{ source: { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Ann_Trason' }, text: 'Ann Trason won the Western States Endurance Run fourteen times between 1989 and 2003.' }],
  results: [], photoCandidates: [],
  bio: ['Ann Trason is the most successful woman in the history of Western States.', 'She won it fourteen times.', 'Her record stood for years.'],
  bestFinishes: [{ race: 'Western States 100', year: 1994, distance: '161 km', time: '17:37:51', position: '1st woman', source: 'Wikipedia' }],
  photos: [], sources: [{ name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Ann_Trason' }],
  ...over,
});

describe('the save checks', () => {
  it('a sound profile passes', () => {
    expect(profileProblems(base())).toEqual([]);
  });
  it('3 to 5 paragraphs, no em dash, no semicolon', () => {
    expect(profileProblems(base({ bio: ['One.', 'Two.'] }))).toContain('2 paragraphs (3-5)');
    expect(profileProblems(base({ bio: ['a', 'b', 'c', 'd', 'e', 'f'] }))).toContain('6 paragraphs (3-5)');
    expect(profileProblems(base({ bio: ['A — b.', 'Two.', 'Three.'] }))).toContain('em dash');
  });
  it('no UTMB Index, one "won" opening at most, no "runner who races for" opening', () => {
    expect(profileProblems(base({ bio: ['Ann Trason holds a UTMB Index of 700.', 'Two.', 'Three.'] }))).toContain('mentions the UTMB Index: leave it out, the page shows it live');
    expect(profileProblems(base({ bio: ['Ann Trason ran.', 'She won it twice. She won it again.', 'Three.'] }))).toContain('2 sentences open "He/She won": at most one, vary the openings');
    expect(profileProblems(base({ bio: ['Ann Trason is an American trail runner who races for HOKA.', 'Two.', 'Three.'] }))[0]).toMatch(/runner who races for/);
    expect(profileProblems(base({ bio: ['Ann Trason ran.', 'She won it twice.', 'Three.', '* She holds a UTMB Index of 700.'] }))).toEqual([]);
  });
  it('any wording of the UTMB Index is refused', () => {
    for (const s of ['His UTMB Index stands at 638.', 'Her general UTMB Index stands at 526.', 'He does not currently hold a UTMB Index.', 'Her UTMB general index stands at 767.', 'A namesake is listed with UTMB as a US athlete with no current UTMB Index.'])
      expect(profileProblems(base({ bio: ['Ann Trason ran.', s, 'Three.'] }))).toContain('mentions the UTMB Index: leave it out, the page shows it live');
  });
  it('a near-copy of a source is refused', () => {
    expect(profileProblems(base({ bio: ['Ann Trason won the Western States Endurance Run fourteen times between 1989 and 2003.', 'Two.', 'Three.'] }))).toContain('near-copy of a source');
  });
  it('every best finish names a source the profile lists', () => {
    const f = base({ bestFinishes: [{ race: 'Comrades', year: 1996, distance: null, time: null, position: '1st woman', source: 'Runner’s World' }] });
    expect(profileProblems(f)).toContain('best finish "Comrades 1996" cites Runner’s World, not a listed source');
  });
  it('photos: at most one of each kind, credited, sourced, and never an agency', () => {
    const p = (over: object = {}) => ({ kind: 'portrait' as const, url: 'https://x/y.jpg', credit: 'Photo: Jane Smith / iRunFar', licence: null, source_url: 'https://irunfar.com/a', ...over });
    expect(profileProblems(base({ photos: [p()] }))).toEqual([]);
    expect(profileProblems(base({ photos: [p(), p()] }))).toContain('two portrait photos');
    expect(profileProblems(base({ photos: [p({ credit: 'Photo: Getty Images' })] }))).toContain('agency photo (portrait): Photo: Getty Images');
    expect(profileProblems(base({ photos: [p({ credit: 'Photo: PA Wire / PA Images' })] }))).toContain('agency photo (portrait): Photo: PA Wire / PA Images');
    expect(profileProblems(base({ photos: [p({ credit: '' })] }))).toEqual([]);
    expect(profileProblems(base({ photos: [p({ source_url: '' })] }))).toContain('portrait photo has no source page');
  });
  it('a bare "PA" credit is refused as an agency photo', () => {
    const p = { kind: 'portrait' as const, url: 'https://x/y.jpg', credit: 'Photo: PA', licence: null, source_url: 'https://pa.media/a' };
    expect(profileProblems(base({ photos: [p] }))).toContain('agency photo (portrait): Photo: PA');
  });
  it('a photo hosted on an agency domain is refused even with a clean credit', () => {
    const p = { kind: 'portrait' as const, url: 'https://x/y.jpg', credit: 'Photo: Jane Smith', licence: null, source_url: 'https://www.gettyimages.com/photo/123' };
    expect(profileProblems(base({ photos: [p] }))).toContain('agency photo host (portrait): https://www.gettyimages.com/photo/123');
    const q = { kind: 'action' as const, url: 'https://media.apnews.com/photo/456.jpg', credit: 'Photo: Jane Smith', licence: null, source_url: 'https://example.com/a' };
    expect(profileProblems(base({ photos: [q] }))).toContain('agency photo host (action): https://example.com/a');
  });
  it('a profile needs a name, a slug and at least one source', () => {
    expect(profileProblems(base({ sources: [] }))).toContain('no sources');
  });
  it('a slug that is not lowercase words joined by single hyphens is refused', () => {
    expect(profileProblems(base({ slug: 'Ann_Trason' }))).toContain('invalid slug: Ann_Trason');
    expect(profileProblems(base({ slug: 'ann--trason' }))).toContain('invalid slug: ann--trason');
    expect(profileProblems(base({ slug: 'ann-trason-' }))).toContain('invalid slug: ann-trason-');
    expect(profileProblems(base({ slug: 'ann-trason' }))).toEqual([]);
  });
});
