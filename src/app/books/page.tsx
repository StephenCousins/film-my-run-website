import type { Metadata } from 'next';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import BookCards from '@/components/books/BookCards';
import { absoluteCover, books, booksItemListJsonLd, jsonLdHtml, SITE } from '@/lib/books';

const TITLE = 'Running Books by Stephen Cousins';
const DESCRIPTION =
  'Running books by Stephen Cousins of Film My Run: ultramarathons, UTMB, parkrun, marathons, trivia and puzzles. Paperback, hardcover and Kindle on Amazon.';
const PAGE_URL = `${SITE}/books`;
const IMAGE = { url: absoluteCover(books[0]), width: 562, height: 900, alt: `Cover of ${books[0].title} by Stephen Cousins` };

export const metadata: Metadata = {
  title: TITLE,
  alternates: { canonical: PAGE_URL },
  description: DESCRIPTION,
  openGraph: { type: 'website', url: PAGE_URL, title: TITLE, description: DESCRIPTION, siteName: 'Film My Run', locale: 'en_GB', images: [IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [IMAGE.url] },
};

export default function BooksPage() {
  return (
    <div className="min-h-screen bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(booksItemListJsonLd()) }} />
      <Header />
      <main className="pt-20 lg:pt-24">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 lg:py-20">
          <p className="text-sm font-semibold uppercase tracking-wider text-orange-400">Books</p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-foreground mt-4 mb-4">Books by Stephen Cousins</h1>
          <p className="text-lg text-secondary max-w-2xl mb-10">
            Written between races. All on Amazon, in paperback, hardcover or Kindle.
          </p>
          <BookCards />
        </section>
      </main>
      <Footer />
    </div>
  );
}
