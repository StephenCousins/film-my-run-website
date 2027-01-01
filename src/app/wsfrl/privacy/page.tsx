import { Metadata } from 'next';
import type { ReactNode } from 'react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

export const metadata: Metadata = {
  title: 'WSFRL app: Privacy Policy',
  alternates: { canonical: 'https://filmmyrun.com/wsfrl/privacy' },
  description: 'How the West Sussex Fun Run League app for iPhone and Android handles your data. Short version: very little, and nothing that says who you are unless you suggest a correction.',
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
const Mail = () => (
  <a href={`mailto:${CONTACT}`} className="text-orange-500 hover:text-orange-600">
    {CONTACT}
  </a>
);

export default function WsfrlPrivacyPage() {
  return (
    <>
      <Header />
      <main className="pt-20 lg:pt-24 bg-background min-h-screen">
        <div className="container py-12 lg:py-16">
          <div className="max-w-3xl mx-auto">
            <h1 className="font-display text-3xl lg:text-4xl font-bold text-foreground mb-8">WSFRL app: Privacy Policy</h1>

            <div className="prose prose-zinc dark:prose-invert max-w-none">
              <p className="text-secondary text-sm mb-8">Last updated: 1 January 2027</p>

              <Section title="The short version">
                <P>
                  The West Sussex Fun Run League app has no account, no sign-in, no analytics and no ads. The only time
                  it sends anything about you is if you choose to suggest a correction to a runner&apos;s name (section 3).
                  If you allow notifications, a code that lets us reach your phone is used to send them (section 4).
                  Your email address is used to confirm that request, and is only kept if you ask to be told when the
                  change is made.
                </P>
              </Section>

              <Section title="1. Who we are">
                <P>
                  The app is made by Stephen Cousins (Film My Run) in the United Kingdom. Questions about this policy go
                  to <Mail />.
                </P>
              </Section>

              <Section title="2. Results and fixtures">
                <P>
                  Fixtures, race information and results from 2007 onwards are built into the app. They come from the
                  league&apos;s archive of race results and from wsfrl.co.uk. They include runners&apos; names, clubs and
                  finishing times, as published by the league and its member clubs after each race.
                </P>
                <P>
                  New results arrive each week: the app downloads the latest results from the league&apos;s results
                  server when it opens. That download only brings results down to your phone. The app sends nothing
                  about you with it.
                </P>
                <P>
                  If you&apos;d like your name changed or taken out of the results, use the correction form (section 3)
                  or email <Mail /> and it will be changed in the next weekly update.
                </P>
              </Section>

              <Section title="3. Suggesting a correction">
                <P>
                  A runner&apos;s page has a &ldquo;Suggest a correction&rdquo; form, for a misspelt name, a name change
                  or two records that are the same person. If you send one, the app sends what you type (the names and
                  any details) and your email address to our results server.
                </P>
                <P>
                  We use your email to send you a link to confirm the request. If you also tick &ldquo;Email me when
                  it&apos;s done&rdquo;, we keep your email, encrypted, until the change is made, email you to say so,
                  and then delete it. If the request is turned down, it&apos;s deleted without an email. Otherwise your
                  email isn&apos;t stored. It&apos;s never shown anywhere or used for anything else. The request itself (the names and details) is kept so the change can be
                  checked and made. Once a correction is made, the results show the corrected name, and a former name may
                  appear on that runner&apos;s page as &ldquo;Previously raced as&rdquo;. Nothing is sent unless you fill
                  in the form and tap send.
                </P>
              </Section>

              <Section title="4. Notifications">
                <P>
                  If you allow notifications, the app reminds you about races and tells you when results are published.
                  You can turn either off in the app under About, or in your phone&apos;s settings. Race reminders are
                  set on the phone itself, and your answer to &ldquo;Are you going?&rdquo; stays there.
                </P>
                <P>
                  To tell you that results are in, iPhones give our results server a code from Apple that lets it reach
                  your phone. It isn&apos;t linked to your name, and it&apos;s deleted when you turn results
                  notifications off. On Android, Google&apos;s Firebase Cloud Messaging delivers them: Google gives the
                  app a code of its own and we don&apos;t store it.
                </P>
                <P>
                  The league website, westsussexfunrunleague.uk, can send the same notifications if you press
                  &ldquo;Notify me about races and results&rdquo;. Our server then keeps the address your browser gives
                  it for notifications, until you turn them off.
                </P>
              </Section>

              <Section title="5. Maps and race films">
                <P>
                  A race page shows a map of the venue. On iPhone, the app sends the venue&apos;s postcode to Apple Maps
                  to place the pin, and Directions opens Apple Maps. On Android, the app sends nothing for the map: tapping
                  it opens the postcode in your maps app (usually Google Maps). Nothing about you goes with the postcode,
                  and the maps app&apos;s own privacy policy covers what happens there.
                </P>
                <P>
                  Some race pages show a Film My Run race film. The film&apos;s thumbnail picture loads from YouTube when
                  the page opens, and the film itself only loads, in YouTube&apos;s privacy-enhanced mode, when you tap
                  play. YouTube&apos;s privacy policy covers the film once it plays.
                </P>
              </Section>

              <Section title="6. Links">
                <P>Links to the league website and club websites open in your browser (Safari on iPhone). Those sites have their own privacy policies.</P>
              </Section>

              <Section title="7. Crash reports">
                <P>
                  If you&apos;ve allowed it on your iPhone, Apple may share anonymous crash reports and usage figures with
                  us. They don&apos;t identify you. You can change this in the iPhone&apos;s Settings under Privacy &amp;
                  Security, Analytics &amp; Improvements.
                </P>
                <P>
                  On Android, Google Play may share anonymous crash reports and app performance figures with us, if
                  you&apos;ve allowed your phone to send usage and diagnostics to Google. They don&apos;t identify you.
                  The app itself has no crash reporting or analytics of its own.
                </P>
              </Section>

              <Section title="8. Emailing us">
                <P>If you email <Mail />, we keep your email so we can reply, and delete it on request.</P>
              </Section>

              <Section title="9. Children">
                <P>
                  The app has no accounts. Apart from a correction someone chooses to send (section 3) and the
                  notification code (section 4), it collects no personal data from anyone, children included. Junior race results appear as the league publishes them.
                </P>
              </Section>

              <Section title="10. Changes">
                <P>If this policy changes in a way that matters, we&apos;ll say so on this page and in the app&apos;s release notes.</P>
              </Section>

              <Section title="11. Contact">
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
