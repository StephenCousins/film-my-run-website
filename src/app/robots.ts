import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // /_next/ stays crawlable: Google needs its CSS, JS and /_next/image to render and index pages.
        disallow: ['/api/', '/admin/', '/login', '/register'],
      },
    ],
    sitemap: ['https://filmmyrun.com/sitemap.xml', 'https://filmmyrun.com/news-sitemap.xml'],
  };
}
