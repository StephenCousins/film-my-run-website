import { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

export const metadata: Metadata = {
  title: 'Garmin Connect: Privacy Policy',
  alternates: { canonical: 'https://filmmyrun.com/garmin/privacy' },
  description:
    'How Film My Run receives, uses and protects your Garmin Connect health and activity data: what we receive, who processes it, AI coaching, and how to see, delete or disconnect it at any time.',
};

const CONTACT = 'stephen@filmmyrun.com';
const GARMIN_ACCOUNT = 'https://connect.garmin.com/modern/settings/accountInformation';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="font-display text-xl font-bold text-foreground mb-4">{title}</h2>
      {children}
    </section>
  );
}
const P = ({ children }: { children: ReactNode }) => <p className="text-secondary mb-4">{children}</p>;
const H3 = ({ children }: { children: ReactNode }) => <h3 className="font-display text-lg font-semibold text-foreground mb-3">{children}</h3>;
const List = ({ children }: { children: ReactNode }) => <ul className="list-disc list-inside text-secondary space-y-2 mb-4">{children}</ul>;
const Mail = () => (
  <a href={`mailto:${CONTACT}`} className="text-orange-500 hover:text-orange-600">
    {CONTACT}
  </a>
);
const GarminAccount = () => (
  <a href={GARMIN_ACCOUNT} target="_blank" rel="noopener noreferrer" className="text-orange-500 hover:text-orange-600">
    Garmin Connect Account Management
  </a>
);

export default function GarminPrivacyPage() {
  return (
    <>
      <Header />
      <main className="pt-20 lg:pt-24 bg-background min-h-screen">
        <div className="container py-12 lg:py-16">
          <div className="max-w-3xl mx-auto">
            <h1 className="font-display text-3xl lg:text-4xl font-bold text-foreground mb-8">Garmin Connect: Privacy Policy</h1>

            <div className="prose prose-zinc dark:prose-invert max-w-none">
              <p className="text-secondary text-sm mb-8">Last updated: 23 December 2026</p>

              <Section title="The short version">
                <P>
                  If you connect your Garmin account, Garmin sends us summaries of your activities and health. We use
                  them only for your own running and health coaching, and to tick off training sessions in the Film My
                  Run app. Garmin data is never sold, rented, or shared for advertising or marketing. You can see,
                  export or delete it, and you can disconnect at any time.
                </P>
                <P>
                  This page covers Garmin data only. Everything else is in the main{' '}
                  <Link href="/privacy" className="text-orange-500 hover:text-orange-600">
                    Privacy Policy
                  </Link>
                  .
                </P>
              </Section>

              <Section title="1. Who we are">
                <P>
                  Film My Run is run by Stephen Cousins in the United Kingdom, and is the data controller for the
                  Garmin data described here. We follow the UK General Data Protection Regulation (UK GDPR) and the
                  Data Protection Act 2018. Questions go to <Mail />. Film My Run is not made or endorsed by Garmin.
                </P>
              </Section>

              <Section title="2. Two ways to connect">
                <List>
                  <li>
                    <strong>The Film My Run app:</strong> you connect Garmin in the app so your runs and walks can tick
                    off sessions in your training plan, and, if you choose, so planned workouts can be sent to your watch.
                  </li>
                  <li>
                    <strong>Personal coaching (Garmin Connect Developer API):</strong> you connect Garmin on
                    filmmyrun.com so your synced health and activity summaries can be used to give you personal
                    training and recovery guidance.
                  </li>
                </List>
                <P>
                  Either way, you sign in on Garmin&apos;s own page and choose what to share. We never see your Garmin
                  password, and we never change anything in your Garmin account apart from workouts you ask the app to
                  send.
                </P>
              </Section>

              <Section title="3. What Garmin data we receive">
                <P>Garmin sends us only the kinds of data you allow on its consent screen. That can include:</P>
                <H3>Activities</H3>
                <List>
                  <li>Runs, walks, hikes and other workouts: type, start time, duration, distance, pace and speed</li>
                  <li>Heart rate, elevation, cadence, calories and laps, and the route where the activity has one</li>
                  <li>Activities you edit or add by hand in Garmin Connect, and activities your watch detects on its own</li>
                </List>
                <H3>Health summaries</H3>
                <List>
                  <li>Daily summaries (steps, calories, intensity minutes, resting heart rate) and shorter epoch summaries through the day</li>
                  <li>Sleep, heart rate, heart rate variability (HRV), stress and Body Battery</li>
                  <li>Body composition (such as weight), blood pressure, respiration, pulse ox and skin temperature</li>
                  <li>User metrics such as VO2 max and fitness age, Garmin&apos;s scores, and women&apos;s health data if you track it</li>
                </List>
                <P>
                  We also receive your Garmin user ID (a number Garmin uses to tell accounts apart, not your name or
                  email address), the permissions you have granted, and the access keys Garmin issues so it knows the
                  data is for you. Those keys are stored securely on our server and never shown to anyone.
                </P>
              </Section>

              <Section title="4. How we use it">
                <P>Garmin data is used strictly for the person who connected it, and only to:</P>
                <List>
                  <li>Give you personal running and health coaching: training suggestions, recovery guidance and progress over time</li>
                  <li>Tick off sessions in your Film My Run app training plan and keep your race predictions up to date, if you connected through the app</li>
                  <li>Send planned workouts to your watch, only if you ask the app to</li>
                </List>
                <P>
                  We do not use it for anything else. We do not combine it with data about other people, publish it, or
                  use it to build profiles for anyone but you.
                </P>
              </Section>

              <Section title="5. Who processes it">
                <P>Garmin data reaches only these services, each of which handles it on our behalf:</P>
                <List>
                  <li><strong>Garmin:</strong> sends us the data you allow, and receives workouts you ask the app to send</li>
                  <li><strong>Hetzner Cloud:</strong> server hosting in Europe</li>
                  <li><strong>Railway:</strong> hosting the website, the app&apos;s server and our database</li>
                  <li>
                    <strong>AI coaching via Grok Bot:</strong> only for people who connect Garmin Connect for personal
                    coaching (see section 7)
                  </li>
                </List>
                <P>We share Garmin data with no one else, unless the law requires it.</P>
              </Section>

              <Section title="6. No sale, no advertising">
                <P>
                  Garmin data is never sold, rented, or shared for advertising or marketing, and it is never used to
                  show you ads. We do not use advertising or tracking cookies anywhere on Film My Run.
                </P>
              </Section>

              <Section title="7. AI Transparency Statement">
                <P>
                  If you connect Garmin Connect for personal coaching, AI coaching tools (Grok Bot) process your synced
                  health and activity summaries to generate personalised training and recovery guidance, such as how
                  hard to train this week or when to take an easy day.
                </P>
                <List>
                  <li>The AI sees only the Garmin summaries described in section 3, for the person being coached</li>
                  <li>Garmin data from the Film My Run app connection alone is not used for AI coaching</li>
                </List>
                <P>
                  <strong>
                    AI coaching is general training guidance. It does not provide medical advice, diagnosis, or
                    treatment.
                  </strong>{' '}
                  It can be wrong. If you are injured, unwell, or unsure whether a training load is safe for you, talk
                  to a doctor or other qualified health professional.
                </P>
              </Section>

              <Section title="8. How long we keep it">
                <List>
                  <li>App connection: runs and walks are kept for 60 days, and deleted at once when you disconnect or delete your Film My Run account</li>
                  <li>Coaching connection: Garmin&apos;s access keys are deleted as soon as you disconnect. The summaries already received are kept for your coaching history until you ask us to delete them</li>
                </List>
              </Section>

              <Section title="9. Your rights, and withdrawing consent">
                <P>
                  We use Garmin data because you consented to it. Under UK GDPR you can ask to access, correct, export
                  or delete the Garmin data we hold about you, or to restrict or object to how we use it. Email{' '}
                  <Mail /> and we will reply within a month. An export comes as a standard JSON file.
                </P>
                <P>You can withdraw consent and disconnect Garmin at any time:</P>
                <List>
                  <li>
                    In <GarminAccount /> (Garmin Connect, Settings, Account Information, then remove Film My Run from
                    connected apps). Garmin tells us, and we stop receiving your data
                  </li>
                  <li>In the Film My Run app, for the app connection: disconnect Garmin in the app&apos;s settings</li>
                  <li>By emailing <Mail />, and we will disconnect you and delete your Garmin data</li>
                </List>
                <P>
                  You can also complain to the Information Commissioner&apos;s Office:{' '}
                  <a href="https://ico.org.uk" target="_blank" rel="noopener noreferrer" className="text-orange-500 hover:text-orange-600">
                    ico.org.uk
                  </a>
                </P>
              </Section>

              <Section title="10. Security">
                <P>
                  Garmin data travels over HTTPS. Garmin&apos;s access keys are kept only on our server and are never
                  sent to your browser, shown on a page or written to logs. The coaching data can be read only with a
                  private key that we hold.
                </P>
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
