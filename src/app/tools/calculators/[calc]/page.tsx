import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_OG_IMAGES } from '@/lib/og';
import CalculatorsView from '../CalculatorsView';

// One page per calculator, so each can be found on its own. Ids match CalculatorsView's list.
const PAGES: Record<string, { title: string; description: string; intro: string }> = {
  pace: {
    title: 'Pace Calculator',
    description: 'Free running pace calculator. Turn a distance and time into pace per km and per mile, speed, and equivalent times for other distances.',
    intro: 'Enter a distance and a time to get your pace per kilometre and per mile, your speed, and the same effort over other race distances.',
  },
  predictor: {
    title: 'Race Time Predictor',
    description: 'Predict your next race time from a recent result, using 2.4 million real UK race finishes, with adjustments for climb and terrain.',
    intro: 'Give a recent race result and get a predicted time for another distance. The predictions come from 2.4 million real UK finishes, and allow for climb and terrain.',
  },
  vo2max: {
    title: 'VO2 Max Calculator',
    description: 'Estimate your VO2 max from a recent race result (VDOT) or a Cooper test. Free running calculator.',
    intro: 'Estimate your VO2 max from a recent race result, using VDOT, or from a 12-minute Cooper test.',
  },
  'age-grade': {
    title: 'Age Grading Calculator',
    description: 'Age-grade a running time with the World Masters Athletics (WMA) 2023 factors. See your percentage and age-graded time.',
    intro: 'Age grading compares your time with the best for your age and sex. This calculator uses the World Masters Athletics 2023 factors, for runners aged 30 to 110.',
  },
  elevation: {
    title: 'Elevation Adjustment Calculator',
    description: 'Adjust a running time for hills. Naismith-based calculator for climb, descent and terrain on trail and road races.',
    intro: "Hills slow everyone down. Adjust a flat time for the climb, descent and terrain of a course, using Naismith's Rule.",
  },
  zones: {
    title: 'Heart Rate Training Zones Calculator',
    description: 'Work out your heart rate and pace training zones from your maximum and resting heart rate. Free running calculator.',
    intro: 'Work out your heart rate training zones from your maximum and resting heart rate, using heart rate reserve, along with matching pace zones.',
  },
  nutrition: {
    title: 'Race Nutrition Calculator',
    description: 'Plan carbohydrate, fluid and sodium for a race. Hourly and total amounts for marathons and ultras.',
    intro: 'Plan what to eat and drink in a race: carbohydrate, fluid and sodium per hour, and the totals for your finishing time.',
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((calc) => ({ calc }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ calc: string }> }): Promise<Metadata> {
  const { calc } = await params;
  const page = PAGES[calc];
  if (!page) return {};
  const url = `https://filmmyrun.com/tools/calculators/${calc}`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: { title: `${page.title} | Film My Run`, description: page.description, url, images: DEFAULT_OG_IMAGES },
  };
}

export default async function CalculatorPage({ params }: { params: Promise<{ calc: string }> }) {
  const { calc } = await params;
  const page = PAGES[calc];
  if (!page) notFound();
  return <CalculatorsView key={calc} initial={calc} heading={page.title} intro={page.intro} />;
}
