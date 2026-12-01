/** RSS 2.0 for the blog, advertised in the root layout as /blog/rss.xml. */
export interface FeedPost {
  slug: string;
  title: string;
  excerpt: string | null;
  publishedAt: Date;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildBlogRss(posts: FeedPost[], baseUrl = 'https://filmmyrun.com'): string {
  const items = posts
    .map((p) => {
      const url = `${baseUrl}/blog/${p.slug}`;
      return [
        '    <item>',
        `      <title>${esc(p.title)}</title>`,
        `      <link>${url}</link>`,
        `      <guid isPermaLink="true">${url}</guid>`,
        `      <pubDate>${p.publishedAt.toUTCString()}</pubDate>`,
        p.excerpt ? `      <description>${esc(p.excerpt.replace(/<[^>]+>/g, '').trim())}</description>` : null,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Film My Run - Blog</title>
    <link>${baseUrl}/blog</link>
    <atom:link href="${baseUrl}/blog/rss.xml" rel="self" type="application/rss+xml"/>
    <description>Running stories, race reports, gear reviews and training from Film My Run.</description>
    <language>en-gb</language>
${items}
  </channel>
</rss>
`;
}
