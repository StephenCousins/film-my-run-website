import { Metadata } from 'next';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

// Tester page for the Android preview. When Wilson goes public on Google Play this becomes the public page.
export const metadata: Metadata = {
  title: 'Wilson Index for Android: tester preview',
  alternates: { canonical: 'https://filmmyrun.com/wilson' },
  description: 'A two-minute tour of the Wilson Index app, and how to install the Android tester preview.',
  robots: { index: false, follow: false },
};

const CONTACT = 'stephen@filmmyrun.com';
const MEDIA = 'https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/videos';
const PLAY_TESTING = 'https://play.google.com/apps/testing/com.filmmyrun.wilson';

const Mail = () => (
  <a href={`mailto:${CONTACT}`} className="text-orange-500 hover:text-orange-600">
    {CONTACT}
  </a>
);

export default function WilsonPage() {
  return (
    <>
      <Header />
      <main className="pt-20 lg:pt-24 bg-background min-h-screen">
        <div className="container py-12 lg:py-16">
          <div className="max-w-4xl mx-auto">
            <h1 className="font-display text-3xl lg:text-4xl font-bold text-foreground mb-4">
              Wilson Index for Android: tester preview
            </h1>
            <p className="text-secondary mb-8">
              Thanks for helping me test Wilson on Android. Here&apos;s a two-minute tour, then how to install it.
            </p>

            <video
              className="w-full rounded-2xl bg-black mb-12"
              controls
              playsInline
              preload="metadata"
              poster={`${MEDIA}/wilson-tester-howto.jpg`}
            >
              <source src={`${MEDIA}/wilson-tester-howto.mp4`} type="video/mp4" />
            </video>

            <div className="max-w-3xl">
              <h2 className="font-display text-xl font-bold text-foreground mb-3">Install it</h2>
              <ol className="list-decimal pl-6 text-secondary space-y-2 mb-10">
                <li>
                  Check I&apos;ve added the Google account you use on your phone to the testers group. If not, email me
                  at <Mail /> with that address.
                </li>
                <li>
                  On your phone, open{' '}
                  <a href={PLAY_TESTING} className="text-orange-500 hover:text-orange-600">
                    the Wilson testing page
                  </a>{' '}
                  and tap Become a tester.
                </li>
                <li>Install Wilson Index from the Play Store. If it doesn&apos;t show straight away, give it a few minutes.</li>
              </ol>

              <h2 className="font-display text-xl font-bold text-foreground mb-3">Spotted something odd?</h2>
              <p className="text-secondary mb-10">
                Email me at <Mail />. Say what you tapped and what happened, and a screenshot helps.
              </p>

              <p className="text-sm text-secondary">
                <Link href="/wilson/support" className="hover:text-foreground">Help</Link>
                {' · '}
                <Link href="/wilson/privacy" className="hover:text-foreground">Privacy</Link>
                {' · '}
                Not an official parkrun app.
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
