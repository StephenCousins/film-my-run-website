import { describe, expect, it, vi } from 'vitest';
import { sweepTheWeb, type SweepDeps } from './sweep';

const now = new Date('2026-12-02T05:30:00Z');
const page = (published: string, title = 'Fourteen runners arrested') =>
  `<html><head><meta property="og:title" content="${title}"><meta property="og:site_name" content="BioBioChile">
  <meta property="article:published_time" content="${published}"><meta property="og:image" content="/img.jpg"></head></html>`;

function deps(over: Partial<SweepDeps> = {}) {
  const stored: Parameters<SweepDeps['store']>[0][] = [];
  const d: SweepDeps = {
    search: async () => ['https://biobiochile.cl/a', 'https://old.test/b', 'https://www.youtube.com/watch?v=x', 'https://biobiochile.cl/a'],
    fetchHtml: async (u) => (u.includes('old') ? page('2026-10-01T00:00:00Z', 'Old') : page('2026-12-01T20:00:00Z')),
    known: async () => false,
    store: async (a) => { stored.push(a); },
    ...over,
  };
  return { d, stored };
}

describe('the web sweep', () => {
  it('stores fresh pages once, with their own title, site and photo', async () => {
    const { d, stored } = deps();
    await sweepTheWeb(now, d);
    // Five queries return the same page; the old page and YouTube never count.
    expect(stored).toEqual([{ link: 'https://biobiochile.cl/a', title: 'Fourteen runners arrested', source: 'BioBioChile', pubDate: new Date('2026-12-01T20:00:00Z'), imageUrl: 'https://biobiochile.cl/img.jpg' }]);
  });

  it('skips section and home pages', async () => {
    const section = page('2026-12-01T20:00:00Z').replace('<head>', '<head><meta property="og:type" content="website">');
    const { d, stored } = deps({ search: async () => ['https://podisti.net/maratona', 'https://marathon.news/'], fetchHtml: async (u) => (u.includes('podisti') ? section : page('2026-12-01T20:00:00Z')) });
    await sweepTheWeb(now, d);
    expect(stored).toEqual([]);
  });

  it('skips what the feeds already have', async () => {
    const { d, stored } = deps({ known: async () => true });
    await sweepTheWeb(now, d);
    expect(stored).toEqual([]);
  });

  it('stops quietly when the search cannot run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const search = vi.fn(async () => { throw new Error('Claude API key not set'); });
    const { d } = deps({ search });
    await expect(sweepTheWeb(now, d)).resolves.toBe(0);
    expect(search).toHaveBeenCalledTimes(1);
  });
});
