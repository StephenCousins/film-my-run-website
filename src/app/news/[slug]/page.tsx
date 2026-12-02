import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Calendar, ArrowLeft, ChevronRight } from 'lucide-react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import DailyGamesCard from '@/components/games/DailyGamesCard';
import NewsletterForm from '@/components/newsletter/NewsletterForm';
import { prisma } from '@/lib/db';
import { sanitizeContent } from '@/lib/sanitize';
import { buildArticleJsonLd } from '@/lib/news/article-jsonld';
import { linkRunners, loadNameIndex, mentionedSlugs } from '@/lib/runners/names';
import { storiesAbout } from '@/lib/runners/present';
import { flagEmoji } from '@/lib/runners/flag';
import type { RunnerPhoto } from '@/lib/runners/types';
import RunnerCard from '@/components/runners/RunnerCard';

export const dynamic = 'force-dynamic';

// ============================================
// DATA FETCHING
// ============================================

interface StorySource {
  site: string;
  url: string;
}

async function getStoryBySlug(slug: string) {
  const story = await prisma.news_stories.findUnique({
    where: { slug },
  });

  if (!story || story.status !== 'published') return null;

  const sources = Array.isArray(story.sources)
    ? (story.sources as unknown[]).filter(
        (s): s is StorySource =>
          !!s &&
          typeof (s as StorySource).url === 'string' &&
          typeof (s as StorySource).site === 'string'
      )
    : null;

  return {
    id: story.id,
    title: story.title,
    slug: story.slug,
    excerpt: story.excerpt,
    content: story.content,
    imageUrl: story.image_url,
    sourceUrl: story.source_url,
    sources,
    photoCredit: story.photo_credit,
    roundupDate: (story.published_at ?? story.created_at).toISOString(),
    publishedAt: story.published_at?.toISOString() || story.created_at.toISOString(),
    updatedAt: story.updated_at.toISOString(),
  };
}

async function getRelatedStories(currentSlug: string) {
  const stories = await prisma.news_stories.findMany({
    where: {
      slug: { not: currentSlug },
      status: 'published',
    },
    orderBy: { published_at: 'desc' },
    take: 6, // room to drop the ones already picked as stories about the same runners
  });

  return stories.map((s) => ({
    id: s.id,
    title: s.title,
    slug: s.slug,
    imageUrl: s.image_url,
    publishedAt: s.published_at?.toISOString() || s.created_at.toISOString(),
  }));
}

// ============================================
// METADATA
// ============================================

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const story = await getStoryBySlug(slug);

  // The root loading.tsx streams every page, so its 200 is sent before the page can 404. A missing
  // story says noindex instead, which keeps it out of search results (2 Oct 2026).
  if (!story) return { title: 'Story Not Found', robots: { index: false, follow: true } };

  const url = `https://filmmyrun.com/news/${slug}`;
  const images = story.imageUrl ? [{ url: story.imageUrl, width: 1200, height: 675, alt: story.title }] : [];
  return {
    title: story.title,
    description: story.excerpt,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: story.title,
      description: story.excerpt,
      url,
      siteName: 'Film My Run',
      locale: 'en_GB',
      type: 'article',
      publishedTime: story.publishedAt,
      modifiedTime: story.updatedAt,
      section: 'News',
      images,
    },
    // Without this the layout's site-wide card (title "Film My Run", the default image) was shown.
    twitter: {
      card: 'summary_large_image',
      title: story.title,
      description: story.excerpt,
      images: story.imageUrl ? [story.imageUrl] : [],
    },
  };
}

// ============================================
// NEWS STORY PAGE
// ============================================

export default async function NewsStoryPage({ params }: PageProps) {
  const { slug } = await params;
  const story = await getStoryBySlug(slug);

  if (!story) {
    notFound();
  }

  // Runner names link to their profiles when the page is shown; the stored story never changes.
  const runnerIndex = await loadNameIndex().catch(() => new Map<string, string>());
  const mentioned = [...mentionedSlugs(sanitizeContent(story.content), runnerIndex)];
  // More stories about the runners in this one first, then the latest to fill three.
  const [aboutSame, latest, storyRunners] = await Promise.all([
    storiesAbout(mentioned.slice(0, 3), runnerIndex).catch(() => []),
    getRelatedStories(slug),
    mentioned.length
      ? prisma.runners.findMany({ where: { slug: { in: mentioned }, status: 'published' }, select: { slug: true, name: true, nationality: true, photos: true } })
      : Promise.resolve([]),
  ]);
  const seen = new Set([slug]);
  const relatedStories = [
    ...aboutSame.map((s) => ({ id: s.slug, title: s.title, slug: s.slug, imageUrl: s.imageUrl, publishedAt: s.publishedAt })),
    ...latest,
  ].filter((s) => !seen.has(s.slug) && seen.add(s.slug)).slice(0, 3);
  const runnersHere = mentioned.map((m) => storyRunners.find((r) => r.slug === m)).filter((r) => !!r).slice(0, 6);
  const storyUrl = `https://filmmyrun.com/news/${story.slug}`;

  const articleJsonLd = buildArticleJsonLd(story, storyUrl);

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://filmmyrun.com' },
      { '@type': 'ListItem', position: 2, name: 'News', item: 'https://filmmyrun.com/news' },
      { '@type': 'ListItem', position: 3, name: story.title, item: storyUrl },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      <Header />

      <main className="pt-20 lg:pt-24">
        {/* Hero */}
        <section className="relative">
          <div className="relative h-[40vh] lg:h-[50vh] bg-surface">
            {story.imageUrl ? (
              <Image
                src={story.imageUrl}
                alt={story.title}
                fill
                // The wide desktop hero shows only a strip of the photo and the title covers its
                // lower half; top-aligned, faces in mid-frame sat behind the title (2 Dec 2026).
                className="object-cover object-[center_35%]"
                priority
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-9xl opacity-20">📰</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[rgb(var(--color-background))] via-black/50 to-black/70" />
          </div>

          {/* Title overlay */}
          <div className="container relative -mt-32 lg:-mt-40 z-10">
            <div className="max-w-3xl">
              {/* Breadcrumb */}
              <nav className="flex items-center gap-2 text-sm text-muted mb-4">
                <Link href="/news" className="hover:text-brand transition-colors">
                  News
                </Link>
                <ChevronRight className="w-4 h-4" />
                <span className="text-muted truncate">{story.title}</span>
              </nav>


              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-foreground mb-6 leading-tight">
                {story.title}
              </h1>

              <div className="flex flex-wrap items-center gap-4 text-sm text-muted">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  {new Date(story.publishedAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Photo credit */}
        {story.photoCredit && (
          <div className="container">
            <p className="text-xs text-muted text-right mt-2">{story.photoCredit}</p>
          </div>
        )}

        {/* Content */}
        <section className="py-12 lg:py-16 bg-background">
          <div className="container">
            <div className="grid lg:grid-cols-12 gap-12">
              {/* Main content */}
              <article className="lg:col-span-8">
                <div
                  className="prose prose-lg dark:prose-invert prose-orange max-w-none
                    prose-headings:font-display prose-headings:font-bold
                    prose-p:text-secondary prose-p:leading-relaxed
                    prose-a:text-orange-500 prose-a:no-underline hover:prose-a:underline
                    prose-strong:text-foreground"
                  dangerouslySetInnerHTML={{ __html: linkRunners(sanitizeContent(story.content), runnerIndex) }}
                />

                {/* Sources */}
                <div className="mt-10 pt-8 border-t border-border text-sm text-secondary">
                  {story.sources && story.sources.length > 0 ? (
                    <p>
                      Originally reported in{' '}
                      {story.sources.map((source, index, sources) => (
                        <span key={source.url}>
                          <a
                            href={source.url}
                            rel="nofollow noopener"
                            target="_blank"
                            className="text-orange-500 hover:text-orange-400 transition-colors"
                          >
                            {source.site}
                          </a>
                          {index < sources.length - 1 ? ', ' : ''}
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p>
                      Originally reported in{' '}
                      <a
                        href={story.sourceUrl}
                        rel="nofollow noopener"
                        target="_blank"
                        className="text-orange-500 hover:text-orange-400 transition-colors"
                      >
                        iRunFar
                      </a>
                    </p>
                  )}
                </div>
              </article>

              {/* Sidebar */}
              <aside className="lg:col-span-4">
                <div className="lg:sticky lg:top-28 space-y-8">
                  {/* Back to news */}
                  <Link
                    href="/news"
                    className="inline-flex items-center gap-2 text-muted hover:text-brand transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to News
                  </Link>

                  {/* Runners in this story */}
                  {runnersHere.length > 0 && (
                    <div>
                      <h3 className="font-display text-lg font-semibold text-foreground mb-4">
                        Runners in this story
                      </h3>
                      <ul className="grid grid-cols-3 gap-3">
                        {runnersHere.map((r) => {
                          const photo = (r.photos as unknown as RunnerPhoto[]).find((p) => p.kind === 'portrait')?.url;
                          return (
                            <li key={r.slug}>
                              <Link href={`/runners/${r.slug}`} className="block group">
                                {photo
                                  ? (
                                    <div className="relative w-full aspect-[4/5] rounded-lg overflow-hidden bg-surface-tertiary">
                                      <Image src={photo} alt="" fill sizes="120px" className="object-cover object-top" />
                                    </div>
                                  )
                                  : <RunnerCard name={r.name} flag={flagEmoji(r.nationality)} index={null} className="aspect-[4/5] w-full rounded-lg" />}
                                <span className="block mt-1 text-xs font-semibold leading-snug text-foreground group-hover:text-brand">{r.name}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* Related stories */}
                  {relatedStories.length > 0 && (
                    <div>
                      <h3 className="font-display text-lg font-semibold text-foreground mb-4">
                        More Stories
                      </h3>
                      <div className="space-y-4">
                        {relatedStories.map((related) => (
                          <Link
                            key={related.id}
                            href={`/news/${related.slug}`}
                            className="group flex gap-4"
                          >
                            <div className="w-20 h-20 rounded-lg bg-surface-tertiary overflow-hidden flex-shrink-0">
                              {related.imageUrl && (
                                <Image
                                  src={related.imageUrl}
                                  alt={related.title}
                                  width={80}
                                  height={80}
                                  className="object-cover w-full h-full"
                                />
                              )}
                            </div>
                            <div>
                              <h4 className="font-medium text-foreground group-hover:text-brand transition-colors line-clamp-2 text-sm">
                                {related.title}
                              </h4>
                              <span className="text-xs text-muted mt-1 block">
                                {new Date(related.publishedAt).toLocaleDateString('en-GB', {
                                  day: 'numeric',
                                  month: 'short',
                                })}
                              </span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  <DailyGamesCard />

                  {/* Newsletter */}
                  <div className="p-6 bg-surface rounded-2xl">
                    <NewsletterForm
                      variant="stacked"
                      theme="dark"
                      heading="Stay Updated"
                      description="Get trail running news delivered weekly."
                    />
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
