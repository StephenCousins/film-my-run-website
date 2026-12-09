import { describe, expect, it, vi } from 'vitest';
import { insertFigures, shouldPostAfterPhotos, triggerRacePost } from './photos';

const f = (n: number, caption = '') => ({ url: `https://r2.test/news/s-photo-${n}.webp`, alt: `Alt ${n}`, caption });

describe('insertFigures', () => {
  it('puts the figures after the first paragraph, in order', () => {
    const out = insertFigures('<p>One</p><p>Two</p>', [f(1, 'Cap 1'), f(2)]);
    expect(out.indexOf('photo-1')).toBeLessThan(out.indexOf('photo-2'));
    expect(out.startsWith('<p>One</p>')).toBe(true);
    expect(out.indexOf('photo-2')).toBeLessThan(out.indexOf('<p>Two</p>'));
    expect(out).toContain('<figcaption>Cap 1</figcaption>');
    expect(out.match(/<figcaption>/g)).toHaveLength(1);
  });
  it('is idempotent on re-run and only adds the missing figure', () => {
    const once = insertFigures('<p>One</p><p>Two</p>', [f(1)]);
    expect(insertFigures(once, [f(1)])).toBe(once);
    const twice = insertFigures(once, [f(1), f(2)]);
    expect(twice.match(/photo-1/g)).toHaveLength(1);
    expect(twice.match(/photo-2/g)).toHaveLength(1);
  });
  it('escapes alt and caption', () => {
    const out = insertFigures('<p>One</p>', [{ url: 'https://r2.test/a.webp', alt: 'a "b" <c>', caption: 'x & <y>' }]);
    expect(out).toContain('alt="a &quot;b&quot; &lt;c&gt;"');
    expect(out).toContain('x &amp; &lt;y&gt;');
  });
});

describe('shouldPostAfterPhotos', () => {
  const sk = (reason: string | null) => ({ status: 'skipped', reason });
  it('posts when there is no row', () => expect(shouldPostAfterPhotos(null)).toBe(true));
  it.each(['no photo', 'branded fallback', 'photo too small (812px wide, needs 900)', 'photo too small (source width unknown)'])('posts after skip: %s', (r) =>
    expect(shouldPostAfterPhotos(sk(r))).toBe(true));
  it.each(['daily cap reached', 'race cap reached', 'not chosen today', null])('does not post after skip: %s', (r) =>
    expect(shouldPostAfterPhotos(sk(r))).toBe(false));
  it.each(['posted', 'partial', 'failed'])('does not post when %s', (status) =>
    expect(shouldPostAfterPhotos({ status, reason: 'no photo' })).toBe(false));
});

describe('triggerRacePost', () => {
  it('runs gh with the race cap', () => {
    const run = vi.fn();
    triggerRacePost(7, run);
    expect(run).toHaveBeenCalledWith('gh', ['workflow', 'run', 'social-post.yml', '-f', 'story_id=7', '-f', 'cap=race']);
  });
});
