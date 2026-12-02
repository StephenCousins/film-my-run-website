import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import BuyButtons from '@/components/books/BuyButtons';
import { books, bookBySlug } from '@/lib/books';

// Page for any book without its own hand-made page (/book and /book/first-youve-got-to-finish have their own).
export const dynamicParams = false;
const HAND_MADE = ['first-youve-got-to-finish'];
export const generateStaticParams = () =>
  books.filter((b) => b.path === `/book/${b.slug}` && !HAND_MADE.includes(b.slug)).map((b) => ({ slug: b.slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const book = bookBySlug((await params).slug);
  if (!book) return {};
  return {
    title: `${book.title}: ${book.subtitle}`,
    alternates: { canonical: `https://filmmyrun.com${book.path}` },
    description: `${book.blurb.slice(0, 150)}… By Stephen Cousins, on Amazon.`,
  };
}

export default async function BookPage({ params }: Props) {
  const book = bookBySlug((await params).slug);
  if (!book) notFound();
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="pt-20 lg:pt-24">
        <section className="relative border-b border-border overflow-hidden bg-gradient-to-b from-zinc-900 to-[rgb(var(--color-background))]">
          <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 py-14 lg:py-20 grid md:grid-cols-[1fr_280px] gap-10 items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-orange-400">The book</p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold text-white mt-4 mb-4">{book.title}</h1>
              <p className="text-xl text-zinc-200 mb-6">{book.subtitle}</p>
              <p className="text-lg text-zinc-300 leading-relaxed max-w-2xl">{book.blurb}</p>
              <BuyButtons book={book} />
            </div>
            <div className="relative aspect-[10/16] w-full max-w-[280px] mx-auto shadow-2xl rounded-md overflow-hidden">
              <Image src={book.cover} alt={`Cover of ${book.title} by Stephen Cousins`} fill className="object-cover" sizes="280px" priority />
            </div>
          </div>
        </section>
        <section className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
          <Link href="/books" className="text-orange-400 font-semibold hover:underline">All of Stephen&apos;s books</Link>
        </section>
      </main>
      <Footer />
    </div>
  );
}
