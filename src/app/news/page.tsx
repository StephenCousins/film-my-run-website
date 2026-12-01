import { Metadata } from 'next';

import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import NewsContent from '@/components/news/NewsContent';
import NewsletterForm from '@/components/newsletter/NewsletterForm';

export const dynamic = 'force-dynamic';

// ============================================
// METADATA
// ============================================

export const metadata: Metadata = {
  title: 'Trail & Ultra Running News',
  alternates: { canonical: 'https://filmmyrun.com/news' },
  description: 'The latest news from the world of trail and ultra running. Curated stories from trusted sources, updated daily.',
  keywords: [
    'trail running news',
    'ultra running news',
    'running news',
    'UTMB news',
    'trail race results',
  ],
  openGraph: {
    title: 'Trail & Ultra Running News | Film My Run',
    description: 'The latest news from the world of trail and ultra running.',
  },
};

// ============================================
// TYPES
// ============================================

interface Article {
  id: string;
  title: string;
  link: string;
  description: string;
  imageUrl: string | null;
  pubDate: string;
  source: string;
  category: string;
  isOriginal?: boolean;
  tags?: string[];
  importance?: number;
  /** The biggest story of the last three days (orderForPage): leads the page with a badge. */
  topStory?: boolean;
}

// ============================================
// DATA FETCHING
// ============================================

import { getArticles as fetchArticles } from '@/lib/rss-fetcher';
import { prisma } from '@/lib/db';
import { NEWS_PAGE_OURS_ONLY, orderForPage, storyTags } from '@/lib/news/present';

async function getOriginalStories(): Promise<Article[]> {
  try {
    const stories = await prisma.news_stories.findMany({
      where: { status: 'published' },
      orderBy: { published_at: 'desc' },
    });

    const articles = stories.map((story) => ({
      id: `fmr-${story.id}`,
      title: story.title,
      link: `/news/${story.slug}`,
      description: story.excerpt,
      imageUrl: story.image_url,
      pubDate: story.published_at?.toISOString() || story.created_at.toISOString(),
      source: 'Film My Run',
      category: 'trail',
      isOriginal: true,
      tags: storyTags(story.topic, story.is_uk),
      importance: story.importance ?? 0,
    }));
    // The biggest story of the last three days leads; the rest newest first.
    return orderForPage(articles, new Date());
  } catch (error) {
    console.error('Error fetching original stories:', error);
    return [];
  }
}

async function getArticles(): Promise<Article[]> {
  try {
    if (NEWS_PAGE_OURS_ONLY) {
      return await getOriginalStories();
    }

    const [rssArticles, originalStories] = await Promise.all([
      fetchArticles(14, 100).then((articles) =>
        articles.map((article) => ({
          id: article.id.toString(),
          title: article.title,
          link: article.link,
          description: article.description || '',
          imageUrl: article.image_url,
          pubDate: article.pub_date.toISOString(),
          source: article.source,
          category: article.category || 'trail',
        }))
      ),
      getOriginalStories(),
    ]);

    // Merge: original stories first, then RSS articles by date
    const merged = [...originalStories, ...rssArticles];
    return merged;
  } catch (error) {
    console.error('Error fetching articles:', error);
    return [];
  }
}

// ============================================
// NEWS PAGE
// ============================================

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://filmmyrun.com' },
    { '@type': 'ListItem', position: 2, name: 'News', item: 'https://filmmyrun.com/news' },
  ],
};

export default async function NewsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const pageParam = Number.parseInt((await searchParams).page ?? '1', 10);
  const articles = await getArticles();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <Header />

      <main className="pt-20 lg:pt-24 bg-background min-h-screen">
        {/* A plain masthead, no hero picture: the stories are the top of the page (1 Oct 2026). */}
        <header className="container pt-6 lg:pt-10 pb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h1 className="font-display text-4xl lg:text-5xl font-bold text-foreground">Running News</h1>
            <p className="mt-2 text-secondary">
              Our own reports, trail and ultra first, written every morning.{' '}
              {/* The newest story's own date, not the time the page was loaded. */}
              <span className="text-muted">
                Latest: {new Date(articles[0]?.pubDate ?? Date.now()).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
              </span>
            </p>
          </div>
          <Link href="/runners" className="text-sm font-medium text-brand hover:underline">Runner profiles</Link>
        </header>

        <NewsContent articles={articles} topicChips={NEWS_PAGE_OURS_ONLY} initialPage={Number.isFinite(pageParam) ? pageParam - 1 : 0} />

        {/* Newsletter CTA */}
        <section className="relative py-16 lg:py-24 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-surface via-surface to-surface-secondary" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(248,140,0,0.08),_transparent_60%)]" />
          <div className="container relative">
            <div className="max-w-2xl mx-auto text-center">
              <span className="inline-block px-3 py-1 bg-brand/15 text-brand text-xs font-semibold rounded-full uppercase tracking-wider mb-4">
                Stay in the loop
              </span>
              <h2 className="font-display text-3xl lg:text-4xl font-bold text-foreground mb-4">
                Weekly News Digest
              </h2>
              <p className="text-muted mb-8 leading-relaxed">
                Get the best trail and ultra running stories delivered to your inbox
                every week. No spam, just the news that matters.
              </p>
              <NewsletterForm
                variant="inline"
                theme="light"
                className="max-w-md mx-auto"
              />
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
