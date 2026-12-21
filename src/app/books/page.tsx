import type { Metadata } from 'next';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import BookCards from '@/components/books/BookCards';

export const metadata: Metadata = {
  title: 'Books by Stephen Cousins',
  alternates: { canonical: 'https://filmmyrun.com/books' },
  description: 'Running books by Stephen Cousins of Film My Run: ultramarathons, UTMB, ultra legends, a sub-3 marathon, parkrun, running trivia, the runners we all know and word searches for rest days. Paperback, hardcover and Kindle on Amazon.',
};

export default function BooksPage() {
  return (
    <div className="min-h-screen bg-background">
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
