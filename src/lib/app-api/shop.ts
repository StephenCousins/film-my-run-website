/**
 * The iOS app's catalogue: the same data the website's shop builds from, plus
 * the slugs the app's hero and Today card rotate through. Vests first: they
 * are the newest and the only cut-and-sew product.
 */
import { shopItems, shopCategories } from '@/lib/shop';
import catalog from '../../../data/shop-catalog.json';
import { books, amazonUrl, absoluteCover } from '@/lib/books';

export const FEATURED = ['running-vest-side-stripes', 'running-vest-shoulder-stripe'];

export function appShopCatalogue() {
  const featured = FEATURED.filter((slug) => shopItems.some((i) => i.slug === slug));
  return { generatedAt: (catalog as { generatedAt: string }).generatedAt, categories: shopCategories, items: shopItems, featured, books: appBooks() };
}

/**
 * Stephen's books for the apps' Shop tab, each opening Amazon UK in the browser, untagged until Amazon approves the app.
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
        .map((f) => ({ format: f.format, price: f.price, url: amazonUrl(f.asin, 'app') })),
    }))
    .filter((b) => b.formats.length);
}
