import { describe, it, expect } from 'vitest';
import { appShopCatalogue, BOOK_CARDS, FEATURED } from './shop';

describe('appShopCatalogue', () => {
  it('returns the catalogue with the featured slugs that exist, vests first', () => {
    const c = appShopCatalogue();
    expect(c.items.length).toBeGreaterThan(0);
    expect(c.categories.length).toBeGreaterThan(0);
    expect(c.featured.length).toBeGreaterThan(0);
    for (const slug of c.featured) expect(c.items.some((i) => i.slug === slug)).toBe(true);
    expect(c.items.find((i) => i.slug === c.featured[0])?.category).toBe('vests');
    expect(FEATURED[0]).toBe(c.featured[0]);
  });

  it('lists books with print formats only, each linking to its page here, marked as from the app', () => {
    const { books } = appShopCatalogue();
    expect(books.length).toBeGreaterThan(0);
    for (const b of books) {
      expect(b.formats.length).toBeGreaterThan(0);
      for (const f of b.formats) {
        expect(f.format).not.toBe('Kindle');
        expect(f.url).toMatch(/^https:\/\/filmmyrun\.com\/book(\/[a-z0-9-]+)?\?from=app$/);
      }
    }
  });

  it('gives every book card a real book, opening the in-app guide or its page here, never Amazon', () => {
    const { bookCards } = appShopCatalogue();
    expect(Object.keys(bookCards)).toEqual(Object.keys(BOOK_CARDS)); // a mistyped slug would drop out
    expect(bookCards.nutrition.url).toBe('filmmyrun://guide');
    for (const c of Object.values(bookCards)) {
      expect(c.cover).toMatch(/^https:\/\//);
      expect(c.url).toMatch(/^(filmmyrun:\/\/guide|https:\/\/filmmyrun\.com\/book\/[a-z0-9-]+\?from=app)$/);
    }
    expect(Object.keys(bookCards).some((k) => /howFast/i.test(k))).toBe(false);
  });
});
