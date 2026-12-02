import Image from 'next/image';
import Link from 'next/link';
import { books } from '@/lib/books';

// A card per book, linking to its page. Used on /books and in the shop.
export default function BookCards() {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
      {books.map((b) => (
        <Link key={b.slug} href={b.path} className="group block">
          <div className="relative aspect-[10/16] rounded-md overflow-hidden shadow-lg">
            <Image src={b.cover} alt={`Cover of ${b.title}`} fill className="object-cover group-hover:scale-105 transition-transform" sizes="(min-width: 1024px) 25vw, 50vw" />
          </div>
          <p className="font-semibold text-foreground mt-3 group-hover:text-orange-400">{b.title}</p>
          <p className="text-sm text-secondary">
            {b.formats.filter((f) => f.asin).map((f) => f.format).join(', ')} on Amazon, from{' '}
            {b.formats.filter((f) => f.asin).map((f) => f.price).sort((x, y) => parseFloat(x.slice(1)) - parseFloat(y.slice(1)))[0]}
          </p>
        </Link>
      ))}
    </div>
  );
}
