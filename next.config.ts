import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs';

const nextConfig: NextConfig = {
  // Turnstile's site key, baked into the build for browser AND server, even when empty. Without this an
  // unset NEXT_PUBLIC_ var stays a runtime lookup on the server, and a key set only at runtime would make
  // the server demand tokens from pages built without the widget (docs/bot-protection.md).
  env: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '' },
  // Native module (runner quiz shirt PNGs): load from node_modules, don't bundle.
  serverExternalPackages: ['@resvg/resvg-js'],
  // Image optimization
  images: {
    remotePatterns: [
      // Cloudflare R2 - primary image hosting
      {
        protocol: 'https',
        hostname: 'pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev',
        pathname: '/**',
      },
      // Future custom domain for R2
      {
        protocol: 'https',
        hostname: 'images.filmmyrun.co.uk',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'filmmyrun.co.uk',
        pathname: '/wp-content/uploads/**',
      },
      {
        protocol: 'https',
        hostname: 'www.filmmyrun.co.uk',
        pathname: '/wp-content/uploads/**',
      },
      // Google profile pictures (OAuth)
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
      // Gravatar (for email-based avatars)
      {
        protocol: 'https',
        hostname: '*.gravatar.com',
        pathname: '/**',
      },
      // Strava photos (cloudfront CDN)
      {
        protocol: 'https',
        hostname: 'dgtzuqphqg23d.cloudfront.net',
        pathname: '/**',
      },
      // YouTube thumbnails (film cards)
      {
        protocol: 'https',
        hostname: 'img.youtube.com',
        pathname: '/vi/**',
      },
      // Printify product mockups (shop)
      {
        protocol: 'https',
        hostname: 'images.printify.com',
        pathname: '/**',
      },
      // Contrado product renders (vests)
      {
        protocol: 'https',
        hostname: 'static.contrado.com',
        pathname: '/**',
      },
      // Unsplash (RSS feed placeholder images)
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },

  // Redirects for old WordPress URLs
  async redirects() {
    return [
      // The word game launched as Word Run and was renamed Fartlex the same day (2 Oct 2026).
      { source: '/games/word-run', destination: '/games/fartlex', permanent: true },
      // Each calculator has its own page since 1 Dec 2026; old ?calc= links (runner pages, shares) follow.
      {
        source: '/tools/calculators',
        has: [{ type: 'query', key: 'calc', value: '(?<calc>pace|predictor|vo2max|age-grade|elevation|zones|nutrition)' }],
        destination: '/tools/calculators/:calc',
        permanent: true,
      },
      // www -> apex. Both hosts serve the site, and while the canonical tags
      // already point search engines at the bare domain, a 301 keeps the two
      // from being crawled as separate copies.
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.filmmyrun.com' }],
        destination: 'https://filmmyrun.com/:path*',
        permanent: true,
      },
      // Old WordPress image paths. These live in R2 under wp-uploads/ — the
      // previous destination (images.filmmyrun.co.uk) was a custom domain that
      // was never set up, so every legacy image URL redirected to a dead host.
      {
        source: '/wp-content/uploads/:path*',
        destination:
          'https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/wp-uploads/:path*',
        permanent: true,
      },
      // Old WordPress date-based permalinks
      {
        source: '/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/:slug',
        destination: '/blog/:slug',
        permanent: true,
      },
      {
        source: '/:year(\\d{4})/:month(\\d{2})/:slug',
        destination: '/blog/:slug',
        permanent: true,
      },
      // Category pages
      {
        source: '/category/:slug',
        destination: '/blog?category=:slug',
        permanent: true,
      },
      // Tag pages
      {
        source: '/tag/:slug',
        destination: '/blog?tag=:slug',
        permanent: true,
      },
    ];
  },

  // Security headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'origin-when-cross-origin',
          },
        ],
      },
    ];
  },

  // Experimental features
  experimental: {
    // Enable React 19 features
  },
};

export default withSentryConfig(nextConfig, {
  // Suppresses source map upload logs during build
  silent: true,
  // Disable source map upload (no auth token needed)
  sourcemaps: {
    disable: true,
  },
});
