import { describe, expect, it } from 'vitest';
import type { Edition, MustCoverEvent } from '../must-cover';
import { researchEdition, researchToCandidates, type Research } from './research';

const event: MustCoverEvent = {
  name: 'Western States',
  aliases: ['Western States 100'],
  topic: 'trail_ultra',
  editions: [],
  race: { site: 'https://wser.test', entrants: 'https://wser.test/entrants' },
};
const ed: Edition = { start: '2027-06-26', end: '2027-06-27', status: 'confirmed' };
const now = new Date('2027-06-24T06:00:00Z');
const longText = 'Jim Walmsley leads the entrants list after his course record run on the Western States trail. '.repeat(8);

const research: Research = {
  confirmedStart: '2027-06-26',
  resultsOfficial: false,
  factSheet: 'Course: 100.2 miles, Olympic Valley to Auburn.',
  pages: [
    { url: 'https://wser.test/entrants', site: 'Western States', title: 'Entrants', text: 'Research copy of the entrants list.' },
    { url: 'https://irunfar.test/preview', site: 'iRunFar', title: 'WSER preview', text: 'Research copy of the preview.' },
  ],
  photo: { url: 'https://wser.test/media/start.jpg', credit: 'Photo: Western States' },
};

const envelope = (o: object) => JSON.stringify(o);

describe('researchEdition', () => {
  it('parses a valid claude -p envelope into Research, with the right CLI args', async () => {
    let seen: { args: string[]; stdin: string; timeout: number } | null = null;
    const run = async (args: string[], stdin: string, timeout: number) => {
      seen = { args, stdin, timeout };
      return envelope({ is_error: false, result: '```json\n' + JSON.stringify(research) + '\n```' });
    };
    const r = await researchEdition(event, ed, 'preview', run);
    expect(r).toEqual(research);
    expect(seen!.args).toEqual(['-p', '--model', 'opus', '--output-format', 'json', '--allowedTools', 'WebSearch,WebFetch',
      '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '']);
    expect(seen!.timeout).toBe(15 * 60_000);
    expect(seen!.stdin).toContain('https://wser.test/entrants');
    expect(seen!.stdin).toContain('2027-06-26');
    expect(seen!.stdin).not.toContain(String.fromCharCode(0x2014));
  });

  it('never marks a preview as official results', async () => {
    const run = async () => envelope({ is_error: false, result: JSON.stringify({ ...research, resultsOfficial: true }) });
    expect((await researchEdition(event, ed, 'preview', run))?.resultsOfficial).toBe(false);
  });

  it('falls back to a web search when the CLI reports an error', async () => {
    const run = async () => envelope({ is_error: true, result: 'usage limit' });
    const queries: string[] = [];
    const r = await researchEdition(event, ed, 'roundup', run, {
      search: async (q) => { queries.push(q); return { urls: ['https://wser.test/results', 'https://dead.test/x'], costUsd: 0, via: 'claude-web' as const }; },
      fetchHtml: async (u) => (u.includes('wser') ? `<html><head><title>Results</title></head><body><main><p>${longText}</p><p>${longText}</p><p>${longText}</p></main></body></html>` : null),
    });
    expect(queries).toEqual(['Western States 2027 results']);
    expect(r).toMatchObject({ confirmedStart: null, resultsOfficial: false, factSheet: '', photo: null });
    expect(r!.pages.map((p) => [p.url, p.site, p.title])).toEqual([['https://wser.test/results', 'wser.test', 'Results']]);
    expect(r!.pages[0].text).toContain('Jim Walmsley');
  });

  it('falls back when the CLI throws or the reply is not JSON, and returns null when both fail', async () => {
    const failSearch = { search: async () => { throw new Error('no search'); }, fetchHtml: async () => null };
    expect(await researchEdition(event, ed, 'preview', async () => { throw new Error('ENOENT'); }, failSearch)).toBeNull();
    expect(await researchEdition(event, ed, 'preview', async () => envelope({ result: 'not json at all' }), failSearch)).toBeNull();
  });
});

describe('researchToCandidates', () => {
  it('prefers the fetched text, falls back to the research copy, and puts the photo on the first only', async () => {
    const html = `<html><head><meta property="article:published_time" content="2027-06-20T10:00:00Z"></head><body><article><p>${longText}</p><p>${longText}</p><p>${longText}</p></article></body></html>`;
    const short = '<html><body><article><p>Too short to trust as the page text, really.</p></article></body></html>';
    const cands = await researchToCandidates(research, now, async (u) => (u.includes('wser') ? html : short));
    expect(cands.map((c) => [c.url, c.source, c.title])).toEqual([
      ['https://wser.test/entrants', 'Western States', 'Entrants'],
      ['https://irunfar.test/preview', 'iRunFar', 'WSER preview'],
    ]);
    expect(cands[0].text).toContain('Jim Walmsley');
    expect(cands[0].pubDate.toISOString()).toBe('2027-06-20T10:00:00.000Z');
    expect(cands[1].text).toBe('Research copy of the preview.');
    expect(cands[1].pubDate).toBe(now);
    expect([cands[0].imageUrl, cands[0].photoCredit]).toEqual(['https://wser.test/media/start.jpg', 'Photo: Western States']);
    expect([cands[1].imageUrl, cands[1].photoCredit]).toEqual([null, null]);
  });

  it('uses the research copy when the page cannot be fetched at all', async () => {
    const cands = await researchToCandidates({ ...research, photo: null }, now, async () => null);
    expect(cands.map((c) => c.text)).toEqual(['Research copy of the entrants list.', 'Research copy of the preview.']);
    expect(cands[0].imageUrl).toBeNull();
  });
});
