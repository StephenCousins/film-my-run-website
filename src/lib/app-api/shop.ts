/**
 * The iOS app's catalogue: the same data the website's shop builds from, plus
 * the slugs the app's hero and Today card rotate through. Vests first: they
 * are the newest and the only cut-and-sew product.
 */
import { shopItems, shopCategories } from '@/lib/shop';
import catalog from '../../../data/shop-catalog.json';
import { books, bookBySlug, appBookUrl, absoluteCover, type Book } from '@/lib/books';

export const FEATURED = ['running-vest-side-stripes', 'running-vest-shoulder-stripe'];

export function appShopCatalogue() {
  const featured = FEATURED.filter((slug) => shopItems.some((i) => i.slug === slug));
  return { generatedAt: (catalog as { generatedAt: string }).generatedAt, categories: shopCategories, items: shopItems, featured, books: appBooks(), bookCards: appBookCards() };
}

/**
 * Stephen's books for the apps' Shop tab, each opening the book's page on this site in the browser.
 * `price` is only for builds up to iOS 1.4 (8) and Android versionCode 5, which can't decode the feed without it.
 * Print formats only: an app link to buy a Kindle ebook outside Apple/Google billing
 * risks App Review (3.1.1), and It's Only 100 Miles is an in-app purchase on iOS.
 */
export function appBooks() {
  return books
    .map((b) => ({
      slug: b.slug,
      title: b.title,
      subtitle: b.subtitle,
      cover: absoluteCover(b), // some covers are local paths on the site; the app needs a full URL
      blurb: b.blurb,
      formats: b.formats
        .filter((f) => f.asin && f.format !== 'Kindle')
        .map((f) => ({ format: f.format, price: f.price, url: appBookUrl(b) })),
    }))
    .filter((b) => b.formats.length);
}

/**
 * Which book each app screen shows under its result (apps from 1.5; a screen not listed shows none).
 * Swap a book here and push: no app update needed. Keys are the apps' own: a calculator's id, with
 * `.fastMarathon` (under 3:30) or `.5k` when the distance and time say so, or a screen's name.
 * How Fast Are You has no card on purpose: nothing sold may lean on parkrun data.
 */
export const BOOK_CARDS: Record<string, string> = {
  trainingZones: 'the-interval-bible',
  vo2max: 'the-interval-bible',
  intervalSession: 'the-interval-bible',
  'pace.fastMarathon': 'how-i-ran-a-sub-3-marathon',
  'racePredictor.fastMarathon': 'how-i-ran-a-sub-3-marathon',
  'racePredictor.5k': 'parkrun-controversies',
  racePacing: 'its-only-100-miles',
  nutrition: 'its-only-100-miles',
  elevation: 'its-only-100-miles',
  runGuessr: 'running-trivia',
  fartlex: 'runners-word-search',
  quiz: 'runners-what-are-we-like',
};

/** It's Only 100 Miles is a guide inside the apps, so its card opens that; the rest open the book's page. */
const cardUrl = (b: Book) => (b.slug === 'its-only-100-miles' ? 'filmmyrun://guide' : appBookUrl(b));

export function appBookCards() {
  return Object.fromEntries(
    Object.entries(BOOK_CARDS).flatMap(([screen, slug]) => {
      const b = bookBySlug(slug);
      return b ? [[screen, { slug, title: b.title, subtitle: b.subtitle, cover: absoluteCover(b), url: cardUrl(b) }]] : [];
    }),
  );
}
