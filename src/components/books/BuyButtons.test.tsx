// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import BuyButtons from './BuyButtons';
import { bookBySlug } from '@/lib/books';

const book = bookBySlug('the-interval-bible')!;
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('BuyButtons', () => {
  it('shows Kindle on the website, and no typed price', () => {
    const { container } = render(<BuyButtons book={book} />);
    expect(screen.getAllByRole('link', { name: /Kindle/ })).toHaveLength(2);
    expect(container.textContent).not.toContain('£');
  });

  it('hides Kindle for someone sent by the app, and on the next book page too', () => {
    window.history.replaceState(null, '', '/book/the-interval-bible?from=app');
    render(<BuyButtons book={book} />);
    expect(screen.queryByRole('link', { name: /Kindle/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: /Paperback/ })[0].getAttribute('href')).toContain('tag=filmmyrun0a-21');
    cleanup();
    window.history.replaceState(null, '', '/book/running-trivia');
    render(<BuyButtons book={bookBySlug('running-trivia')!} />);
    expect(screen.queryByRole('link', { name: /Kindle/ })).toBeNull();
  });
});
