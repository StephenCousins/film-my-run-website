import { prisma } from '@/lib/db';
import { buildBlogRss } from '@/lib/blog/rss';

// Request time, like the sitemaps: the database isn't reachable at build.
export const dynamic = 'force-dynamic';

export async function GET() {
  const posts = await prisma.posts.findMany({
    where: { status: 'published', post_type: 'post', published_at: { not: null } },
    orderBy: { published_at: 'desc' },
    take: 30,
    select: { slug: true, title: true, excerpt: true, published_at: true },
  });
  const xml = buildBlogRss(
    posts.map((p) => ({ slug: p.slug, title: p.title, excerpt: p.excerpt, publishedAt: p.published_at as Date }))
  );
  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
