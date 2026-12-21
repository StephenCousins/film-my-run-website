import { bookBreadcrumbJsonLd, bookJsonLd, jsonLdHtml, type Book } from '@/lib/books';

// Book and BreadcrumbList structured data for one book page (the layout adds the Organization/WebSite graph).
export default function BookJsonLd({ book }: { book: Book }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(bookJsonLd(book)) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(bookBreadcrumbJsonLd(book)) }} />
    </>
  );
}
