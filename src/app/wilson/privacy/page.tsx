import { Metadata } from 'next';
import type { ReactNode } from 'react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

export const metadata: Metadata = {
  title: 'Wilson Index: Privacy Policy',
  alternates: { canonical: 'https://filmmyrun.com/wilson/privacy' },
  description: 'How the Wilson Index app for iPhone and Android handles your data. Short version: it stays on your phone. On iPhone, only your parkrun ID, to fetch your results, and Ask Wilson questions, if you use it, reach our servers. On Android, nothing does.',
};

const CONTACT = 'stephen@filmmyrun.com';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="font-display text-xl font-bold text-foreground mb-4">{title}</h2>
      {children}
    </section>
  );
}
const P = ({ children }: { children: ReactNode }) => <p className="text-secondary mb-4">{children}</p>;
const List = ({ children }: { children: ReactNode }) => <ul className="list-disc list-inside text-secondary space-y-2 mb-4">{children}</ul>;
const Mail = () => (
  <a href={`mailto:${CONTACT}`} className="text-orange-500 hover:text-orange-600">
    {CONTACT}
  </a>
);

export default function WilsonPrivacyPage() {
  return (
    <>
      <Header />
      <main className="pt-20 lg:pt-24 bg-background min-h-screen">
        <div className="container py-12 lg:py-16">
          <div className="max-w-3xl mx-auto">
            <h1 className="font-display text-3xl lg:text-4xl font-bold text-foreground mb-8">Wilson Index: Privacy Policy</h1>

            <div className="prose prose-zinc dark:prose-invert max-w-none">
              <p className="text-secondary text-sm mb-8">Last updated: 30 November 2026</p>

              <Section title="The short version">
                <P>
                  Wilson Index has no account, no sign-in, no analytics and no ads. Everything you put into the app stays
                  on your iPhone, with two exceptions: if you connect your parkrun ID, it is sent to our server to fetch
                  your results and isn&apos;t stored (section 3), and if you use Ask Wilson, your questions are sent to our
                  server (section 8). The Android app sends nothing to our servers at all.
                </P>
              </Section>

              <Section title="1. Who we are">
                <P>
                  Wilson Index is made by Stephen Cousins (Film My Run) in the United Kingdom. Questions about this
                  policy go to <Mail />. Wilson Index is not an official parkrun app and is not affiliated with or
                  endorsed by parkrun.
                </P>
              </Section>

              <Section title="2. What stays on your phone">
                <List>
                  <li>Your home parkrun, how far you&apos;ll travel and the number types you care about</li>
                  <li>Your plan: the events you&apos;ve chosen and the Saturdays you&apos;re away</li>
                  <li>Your parkrun results, if you add them, which the app uses for your Wilson index, Match and new events</li>
                </List>
                <P>
                  None of this is sent to us or anyone else, apart from your parkrun ID (section 3) and the facts that go with a question if you use Ask Wilson (section 8). Deleting the app deletes it. The home screen widget reads
                  the same data on the phone.
                </P>
              </Section>

              <Section title="3. Your parkrun results">
                <P>
                  If you connect your parkrun ID, the app sends it to our server, which reads your public results from
                  parkrun&apos;s website and passes them back to the app. That happens when you connect, when you open
                  the app (at most once an hour) and on Saturday afternoons. Only the ID is sent. The server keeps the
                  results in memory for up to an hour so it doesn&apos;t ask parkrun twice, then forgets them. It never
                  writes your ID down or logs it. The app never opens parkrun&apos;s website, and sets or reads no
                  cookies. Disconnect on the You tab stops it.
                </P>
                <P>
                  On Android it works differently: the app opens your results page on parkrun&apos;s website inside the
                  app, so your ID goes straight to parkrun, not to us. parkrun&apos;s own cookies and privacy policy apply
                  to that page. The app reads the results tables on that one page and keeps them on your phone.
                </P>
              </Section>

              <Section title="4. Event data">
                <P>
                  Once a day the app downloads the latest event numbers, cancellations and anniversaries: a public file
                  hosted on Cloudflare. Like any download it comes from your phone&apos;s internet address, which Cloudflare
                  handles as our hosting provider. The request carries nothing about you, and we don&apos;t log it.
                </P>
              </Section>

              <Section title="5. Notifications">
                <P>
                  The Friday reminder and the Monday heads-ups are scheduled by the app on your phone. There&apos;s no
                  notification server, so we never have your device token. You can turn each one off in Settings.
                </P>
              </Section>

              <Section title="6. Crash reports">
                <P>
                  If you&apos;ve allowed it on your iPhone, Apple may share anonymous crash reports and usage figures with
                  us. They don&apos;t identify you. You can change this in the iPhone&apos;s Settings under Privacy &amp; Security,
                  Analytics &amp; Improvements.
                </P>
                <P>
                  On Android, Google Play may share anonymous crash reports and app performance figures with us, if
                  you&apos;ve allowed it on your phone. They don&apos;t identify you.
                </P>
              </Section>

              <Section title="7. Supporting Wilson">
                <P>
                  Supporting is optional. If you take the monthly support or leave a tip, Apple handles the payment
                  through your Apple ID on iPhone, and Google Play handles it through your Google account on Android.
                  We never see your name, card or account. The store tells the app on your phone which purchases
                  you&apos;ve made, so it can show your supporter badge, and that stays on your phone too.
                </P>
              </Section>

              <Section title="8. Ask Wilson">
                <P>
                  Ask Wilson is an optional chat where you can ask Wilson about parkrun and your results. It asks before
                  it sends anything, and you can use the rest of the app without it. On Android, Ask Wilson is written
                  help that stays on your phone and sends nothing.
                </P>
                <P>
                  When you send a question, the app sends it with some facts it has worked out on your phone, such as your
                  Wilson index, your home event and your challenge progress. It does not send your name, barcode,
                  athlete ID, email or exact location. The app also sends a random ID for this install, used only to
                  limit how many questions can be sent; it isn&apos;t stored.
                </P>
                <P>
                  It goes to our server at filmmyrun.com, which passes it to an AI provider, OpenRouter, which passes it
                  to Anthropic to write the reply. We keep your questions and Wilson&apos;s replies for 90 days, then
                  delete them. We use them to check the chat works and to improve the answers, never for tracking or
                  advertising.
                </P>
                <P>You can stop at any time in the app&apos;s Settings, under Ask Wilson.</P>
              </Section>

              <Section title="9. Emailing us">
                <P>
                  If you email <Mail />, we keep your email so we can reply, and delete it on request.
                </P>
              </Section>

              <Section title="10. Children">
                <P>Wilson Index has no accounts and doesn&apos;t collect personal data from anyone, children included. Ask Wilson sends no name or contact details, and is optional.</P>
              </Section>

              <Section title="11. Changes">
                <P>If this policy changes in a way that matters, we&apos;ll say so on this page and in the app&apos;s release notes.</P>
              </Section>

              <Section title="12. Contact">
                <P>
                  Stephen Cousins, Film My Run: <Mail />
                </P>
              </Section>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
