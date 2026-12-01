import { describe, expect, it } from 'vitest';
import { buildBlogRss } from './rss';

describe('buildBlogRss', () => {
  it('escapes titles, strips HTML from excerpts and links each post', () => {
    const xml = buildBlogRss([
      { slug: 'a-b', title: 'Rock & <Roll>', excerpt: '<p>Hi</p>', publishedAt: new Date('2026-01-02T03:04:05Z') },
      { slug: 'c', title: 'No excerpt', excerpt: null, publishedAt: new Date('2026-01-01T00:00:00Z') },
    ]);
    expect(xml).toContain('<title>Rock &amp; &lt;Roll&gt;</title>');
    expect(xml).toContain('<link>https://filmmyrun.com/blog/a-b</link>');
    expect(xml).toContain('<description>Hi</description>');
    expect(xml).toContain('<pubDate>Fri, 02 Jan 2026 03:04:05 GMT</pubDate>');
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml.match(/<description>/g)).toHaveLength(2); // channel + first post only
  });
});
