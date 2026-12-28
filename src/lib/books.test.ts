import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  books,
  bookBySlug,
  amazonUrl,
  absoluteCover,
  bookMetadata,
  bookJsonLd,
  bookBreadcrumbJsonLd,
  booksItemListJsonLd,
  jsonLdHtml,
} from './books';
import { appBooks } from './app-api/shop';
import { bookForWeek } from './newsletter-auto-populate';

const PATHS: Record<string, string> = {
  'the-interval-bible': '/book/the-interval-bible',
  '100-marathons': '/book/100-marathons',
  'its-only-100-miles': '/book',
  'first-youve-got-to-finish': '/book/first-youve-got-to-finish',
  'parkrun-controversies': '/book/parkrun-controversies',
  'runners-word-search': '/book/runners-word-search',
  'runners-what-are-we-like': '/book/runners-what-are-we-like',
  'legends-of-ultra-running': '/book/legends-of-ultra-running',
  'how-i-ran-a-sub-3-marathon': '/book/how-i-ran-a-sub-3-marathon',
  'running-trivia': '/book/running-trivia',
};

// Every live format and its ISBN-13 (print) or ASIN (Kindle), from the KDP brief of 21 Dec 2026.
const IDS: Record<string, string[]> = {
  'the-interval-bible': ['9798157045968', 'B0HXY63GT2'],
  '100-marathons': ['9798157043841', 'B0HXYDYJYW'],
  'its-only-100-miles': ['9798145299823', 'B0HK8MV2QX'],
  'first-youve-got-to-finish': ['9798145320862', '9798146536064', 'B0HNWPKXTS'],
  'parkrun-controversies': ['9798146969510', '9798146537078', 'B0HQQ11DSK'],
  'runners-word-search': ['9798149249831'],
  'runners-what-are-we-like': ['9798146972671', 'B0HC4LHXFL'],
  'legends-of-ultra-running': ['9798154379561', '9798153946269', 'B0HWZDP2ZH'],
  'how-i-ran-a-sub-3-marathon': ['9798152634884', 'B0HW4LD4WB'],
  'running-trivia': ['9798151967808', 'B0HTT5W7LD'],
};

describe('books', () => {
  it('has the ten books at their paths', () => {
    expect(books).toHaveLength(10);
    expect(Object.fromEntries(books.map((b) => [b.slug, b.path]))).toEqual(PATHS);
    expect(new Set(books.map((b) => b.slug)).size).toBe(10);
  });

  it('includes the three December books with their formats and prices', () => {
    expect(bookBySlug('legends-of-ultra-running')?.formats.map((f) => [f.format, f.asin, f.price])).toEqual([
      ['Paperback', 'B0HWZJF2CX', '£12.99'],
      ['Hardcover', 'B0HWRBKDBK', '£16.99'],
      ['Kindle', 'B0HWZDP2ZH', '£3.99'],
    ]);
    expect(bookBySlug('how-i-ran-a-sub-3-marathon')?.formats.map((f) => [f.format, f.asin, f.price])).toEqual([
      ['Paperback', 'B0HW5FXX5V', '£8.99'],
      ['Kindle', 'B0HW4LD4WB', '£4.99'],
    ]);
    expect(bookBySlug('running-trivia')?.formats.map((f) => [f.format, f.asin, f.price])).toEqual([
      ['Paperback', 'B0HVY8LCK6', '£7.99'],
      ['Kindle', 'B0HTT5W7LD', '£2.99'],
    ]);
  });

  it('leaves out the family book and the pen-name novel', () => {
    const text = JSON.stringify(books).toLowerCase();
    expect(text).not.toContain('aunty vic');
    expect(text).not.toContain('weeping post');
    expect(text).not.toContain('rufus stone');
  });

  it('lists formats Paperback, Hardcover, Kindle in that order', () => {
    const order = ['Paperback', 'Hardcover', 'Kindle'];
    for (const b of books) {
      const idx = b.formats.map((f) => order.indexOf(f.format));
      expect(idx).toEqual([...idx].sort());
    }
  });

  it('keeps every meta description at 155 characters or fewer, with no cut-off ellipsis', () => {
    for (const b of books) {
      expect(b.seo.description.length, b.slug).toBeLessThanOrEqual(155);
      expect(b.seo.description).not.toContain('…');
      expect(b.seo.title).not.toContain('Film My Run'); // the layout template adds it
    }
  });

  it('has a cover for every book: R2, or a file committed under public/', () => {
    for (const b of books) {
      if (b.cover.startsWith('http')) expect(b.cover).toMatch(/^https:\/\/pub-dbf37311fd7c4d94b4e1f0eb78ebdd18\.r2\.dev\//);
      else expect(existsSync(path.join(process.cwd(), 'public', b.cover)), b.cover).toBe(true);
      expect(absoluteCover(b)).toMatch(/^https:\/\//);
    }
    expect(absoluteCover({ ...bookBySlug('running-trivia')!, cover: '/images/x.jpg' })).toBe('https://filmmyrun.com/images/x.jpg');
  });

  it('tags UK Amazon links only', () => {
    expect(amazonUrl('B0HWZJF2CX', 'uk')).toBe('https://www.amazon.co.uk/dp/B0HWZJF2CX?tag=filmmyrun0a-21');
    expect(amazonUrl('B0HWZJF2CX', 'us')).toBe('https://www.amazon.com/dp/B0HWZJF2CX');
  });
});

describe('bookMetadata', () => {
  it('gives every book its own canonical, Open Graph and Twitter card', () => {
    for (const b of books) {
      const m = bookMetadata(b);
      const url = `https://filmmyrun.com${b.path}`;
      expect(m.title).toBe(b.seo.title);
      expect(m.description).toBe(b.seo.description);
      expect(m.alternates?.canonical).toBe(url);
      const og = m.openGraph as Record<string, unknown>;
      expect(og).toMatchObject({ type: 'book', url, title: b.seo.title, description: b.seo.description, siteName: 'Film My Run', locale: 'en_GB' });
      expect((og.images as { url: string }[])[0].url).toBe(absoluteCover(b));
      expect(og.isbn).toBe(IDS[b.slug][0]);
      expect(m.twitter).toMatchObject({ card: 'summary_large_image', title: b.seo.title, description: b.seo.description, images: [absoluteCover(b)] });
    }
  });

  it("keeps the title of Runners: What Are We Like? and the brief's description, minus the Christmas wording", () => {
    const m = bookMetadata(bookBySlug('runners-what-are-we-like')!);
    expect(m.title).toBe('Runners: What Are We Like?');
    expect(m.description).toBe(
      'Thirty runners to collect, each on a trading card with a full-colour cartoon. A funny gift for runners by Stephen Cousins. Paperback and Kindle.',
    );
    expect(String(m.description).length).toBeLessThanOrEqual(155);
  });

  it('the Runners blurb works all year round (no stocking filler after Christmas)', () => {
    const b = bookBySlug('runners-what-are-we-like')!;
    expect(b.blurb).not.toMatch(/stocking|christmas/i);
    expect(b.blurb).toMatch(/^Thirty runners to collect/);
    expect(b.blurb).toMatch(/wee behind a shed\.$/);
  });
});

describe('book JSON-LD', () => {
  it('is a parseable Book with live formats only, and no prices or ratings', () => {
    for (const b of books) {
      const ld = JSON.parse(jsonLdHtml(bookJsonLd(b)));
      expect(ld['@context']).toBe('https://schema.org');
      expect(ld['@type']).toBe('Book');
      expect(ld['@id']).toBe(`https://filmmyrun.com${b.path}#book`);
      expect(ld.url).toBe(`https://filmmyrun.com${b.path}`);
      expect(ld.author).toEqual({ '@type': 'Person', name: 'Stephen Cousins' });
      expect(ld.publisher).toEqual({ '@id': 'https://filmmyrun.com/#organization' });
      expect(ld.image).toBe(absoluteCover(b));
      expect(ld.workExample.map((w: { isbn?: string; identifier?: string }) => w.isbn ?? w.identifier)).toEqual(IDS[b.slug]);
      for (const w of ld.workExample) {
        expect(w['@type']).toBe('Book');
        expect(w.bookFormat).toMatch(/^https:\/\/schema\.org\/(Paperback|Hardcover|EBook)$/);
        expect(w.potentialAction.target).toMatch(/^https:\/\/www\.amazon\.co\.uk\/dp\/[A-Z0-9]{10}$/);
      }
      const text = JSON.stringify(ld);
      expect(text).not.toMatch(/price|offers|aggregateRating|review/i);
    }
  });

  it('has a Home > Books > title breadcrumb', () => {
    const b = bookBySlug('its-only-100-miles')!;
    const ld = JSON.parse(jsonLdHtml(bookBreadcrumbJsonLd(b)));
    expect(ld['@type']).toBe('BreadcrumbList');
    expect(ld.itemListElement.map((i: { item: string }) => i.item)).toEqual([
      'https://filmmyrun.com/',
      'https://filmmyrun.com/books',
      'https://filmmyrun.com/book',
    ]);
    expect(ld.itemListElement[2].name).toBe("It's Only 100 Miles");
  });

  it('lists every book page on /books', () => {
    const ld = JSON.parse(jsonLdHtml(booksItemListJsonLd()));
    expect(ld['@type']).toBe('ItemList');
    expect(ld.itemListElement).toHaveLength(10);
  });

  it('escapes "<" so a string cannot close the script tag', () => {
    const html = jsonLdHtml({ name: '</script><script>alert(1)</script>' });
    expect(html).not.toContain('<');
    expect(JSON.parse(html).name).toBe('</script><script>alert(1)</script>');
  });
});

describe('books elsewhere', () => {
  it('gives the app absolute cover URLs and print formats only', () => {
    const app = appBooks();
    expect(app.map((b) => b.slug)).toEqual(books.map((b) => b.slug));
    for (const b of app) {
      expect(b.cover).toMatch(/^https:\/\//);
      expect(b.formats.every((f) => f.format !== 'Kindle')).toBe(true);
    }
  });

  it('gives the newsletter an absolute cover URL', () => {
    for (let w = 0; w < books.length; w++) expect(bookForWeek(w, 'https://filmmyrun.com')!.imageUrl).toMatch(/^https:\/\//);
  });
});
