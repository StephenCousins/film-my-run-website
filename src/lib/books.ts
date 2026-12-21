// Stephen's books on Amazon. One place for ASINs, prices and the Associates tags.
// KDP uses the same ASIN on every Amazon marketplace.

// Amazon Associates tracking IDs. UK ids end -21, US ids end -20 (a separate Associates account).
// An empty tag gives a plain link, which still works.
const TAG = { uk: 'filmmyrun0a-21', us: '' }; // no US Associates account yet (2 Dec 2026)

export type Format = 'Paperback' | 'Hardcover' | 'Kindle';

export interface Book {
  slug: string;
  path: string; // the book's page on this site
  title: string;
  subtitle: string;
  cover: string;
  blurb: string; // one paragraph for cards and the generic book page
  formats: { format: Format; asin: string; price: string }[]; // price on Amazon UK
}

const COVERS = 'https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/book/covers';

export const books: Book[] = [
  {
    slug: 'legends-of-ultra-running',
    path: '/book/legends-of-ultra-running',
    title: 'Legends of Ultra Running',
    subtitle: 'Fifty runners who went further, from the Victorian six-day races to UTMB',
    cover: `${COVERS}/legends-of-ultra-running.jpg`,
    blurb:
      'Fifty of the greatest ultra runners in history, from Weston and Rowell to Kouros, Trason, Jornet, Dauwalter and Tom Evans, each told through the one race or run that made them. A hundred and fifty years of people who looked at a long way and decided to run it.',
    formats: [
      { format: 'Paperback', asin: 'B0HWZJF2CX', price: '£12.99' },
      { format: 'Hardcover', asin: 'B0HWRBKDBK', price: '£16.99' },
      { format: 'Kindle', asin: 'B0HWZDP2ZH', price: '£5.99' },
    ],
  },
  {
    slug: 'how-i-ran-a-sub-3-marathon',
    path: '/book/how-i-ran-a-sub-3-marathon',
    title: 'How I Ran a Sub-3 Marathon',
    subtitle: 'Every Session of My Paris Training Block, at 53',
    cover: `${COVERS}/how-i-ran-a-sub-3-marathon.jpg`,
    blurb:
      "Eleven Paris Marathons, and the thirteen weeks that finally took me to 2:55:42 at 53. I'm not a coach and I'm not especially talented. This is every session of that block, straight from Strava, and what went right for once.",
    formats: [
      { format: 'Paperback', asin: 'B0HW5FXX5V', price: '£8.99' },
      { format: 'Kindle', asin: 'B0HW4LD4WB', price: '£4.99' },
    ],
  },
  {
    slug: 'running-trivia',
    path: '/book/running-trivia',
    title: 'Running Trivia',
    subtitle: '500 Questions for Runners, from parkrun to the Olympics',
    cover: `${COVERS}/running-trivia.jpg`,
    blurb:
      'Five hundred questions for runners, in 25 themed rounds of 20: from parkrun and the London Marathon to Bob Graham Rounds, carbon plates and the first sub-two-hour marathon. Answers included, every one checked. One for the club Christmas quiz.',
    formats: [
      { format: 'Paperback', asin: 'B0HVY8LCK6', price: '£7.99' },
      { format: 'Kindle', asin: 'B0HTT5W7LD', price: '£2.99' },
    ],
  },
  {
    slug: 'runners-word-search',
    path: '/book/runners-word-search',
    title: "Runners' Word Search",
    subtitle: '100 Puzzles for Rest Days',
    cover: `${COVERS}/runners-word-search.jpg`,
    blurb:
      "A hundred word searches for runners, packed with the language of training, racing and rest days. From race day and fell running to kit, injuries, marshals' shouts and running excuses: 1,710 words and not one of them repeated, plus a bonus Film My Run puzzle. The perfect stocking filler for the runner who needs something to do on a rest day.",
    formats: [{ format: 'Paperback', asin: 'B0HV1TPC4F', price: '£6.99' }],
  },
  {
    slug: 'parkrun-controversies',
    path: '/book/parkrun-controversies',
    title: 'parkrun Controversies',
    subtitle: "It's not a race. Apparently.",
    cover: `${COVERS}/parkrun-controversies-v2.jpg`,
    blurb:
      "It's a run, not a race. So why does everybody care who came first? Course lengths, the records that came off the website, dogs, buggies, Contra, the milestone t-shirts that used to be free, and every other argument that comes with half a million people every Saturday.",
    formats: [
      { format: 'Paperback', asin: 'B0HTJXRR1V', price: '£9.99' },
      { format: 'Hardcover', asin: 'B0HT62YQ9J', price: '£16.99' },
      { format: 'Kindle', asin: 'B0HQQ11DSK', price: '£4.99' },
    ],
  },
  {
    slug: 'runners-what-are-we-like',
    path: '/book/runners-what-are-we-like',
    title: 'Runners',
    subtitle: 'What Are We Like?',
    cover: `${COVERS}/runners-what-are-we-like-v2.jpg`,
    blurb:
      "A spotter's guide to thirty species of runner, from the Snot Rocketeer to the Watch Pauser and the 'Never Again' Liar, each with a full-page illustrated plate. Tick Seen One for your mates and Been One for yourself. The perfect stocking filler for anyone who has ever had a wee behind a shed.",
    formats: [
      { format: 'Paperback', asin: 'B0HT9SVM35', price: '£7.99' },
      { format: 'Kindle', asin: 'B0HC4LHXFL', price: '£2.99' },
    ],
  },
  {
    slug: 'first-youve-got-to-finish',
    path: '/book/first-youve-got-to-finish',
    title: "First, You've Got to Finish",
    subtitle: 'One night, one hundred miles and the British runner who finally won UTMB',
    cover: `${COVERS}/first-youve-got-to-finish.jpg`,
    blurb:
      'Tom Evans had failed at UTMB twice. In August 2025 he lined up again with a storm coming and a three-month-old daughter at home. The story of that night, checkpoint by checkpoint, with stills from the film.',
    formats: [
      { format: 'Paperback', asin: 'B0HSW4S74X', price: '£8.99' },
      { format: 'Hardcover', asin: 'B0HT51HC6N', price: '£14.99' },
      { format: 'Kindle', asin: 'B0HNWPKXTS', price: '£4.99' },
    ],
  },
  {
    slug: 'its-only-100-miles',
    path: '/book',
    title: "It's Only 100 Miles",
    subtitle: "A mid-pack runner's guide to ultramarathons, from your first 50K to 100 miles",
    cover: `${COVERS}/its-only-100-miles.jpg`,
    blurb:
      "Everything I wish someone had told me before my first ultra: how long your race will really take, training in hours not miles, eating at mile 54, kit, crew, the dark bit, and when to stop. Real times from 181 marathons and ultras, in full colour.",
    formats: [
      { format: 'Paperback', asin: 'B0HSXND987', price: '£13.99' },
      { format: 'Kindle', asin: 'B0HK8MV2QX', price: '£7.99' },
    ],
  },
];

export const bookBySlug = (slug: string) => books.find((b) => b.slug === slug);

export function amazonUrl(asin: string, store: 'uk' | 'us') {
  const host = store === 'uk' ? 'www.amazon.co.uk' : 'www.amazon.com';
  return `https://${host}/dp/${asin}${TAG[store] ? `?tag=${TAG[store]}` : ''}`;
}
