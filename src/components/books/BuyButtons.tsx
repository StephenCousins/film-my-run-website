import { amazonUrl, type Book } from '@/lib/books';

// Amazon buttons for one book: UK buttons with prices, then a line of Amazon.com links.
export default function BuyButtons({ book }: { book: Book }) {
  const live = book.formats.filter((f) => f.asin);
  return (
    <div className="mt-8">
      <div className="flex flex-wrap gap-3">
        {live.map((f) => (
          <a key={f.format} href={amazonUrl(f.asin, 'uk')} target="_blank" rel="noopener sponsored"
            className="px-5 py-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-semibold">
            {f.format} <span className="font-normal opacity-90">· {f.price} on Amazon</span>
          </a>
        ))}
      </div>
      <p className="mt-4 text-sm text-zinc-300">
        In the US?{' '}
        {live.map((f, i) => (
          <span key={f.format}>
            {i > 0 && ' · '}
            <a href={amazonUrl(f.asin, 'us')} target="_blank" rel="noopener sponsored" className="text-orange-400 hover:underline">
              {f.format}
            </a>
          </span>
        ))}{' '}
        on Amazon.com
      </p>
      <p className="mt-2 text-xs text-zinc-400">As an Amazon Associate I earn from qualifying purchases.</p>
    </div>
  );
}
