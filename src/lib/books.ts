// Stephen's books on Amazon. One place for ASINs, ISBNs, prices, the Associates tags and each page's SEO.
// KDP uses the same ASIN on every Amazon marketplace.
import type { Metadata } from 'next';

// Amazon Associates tracking IDs. UK ids end -21, US ids end -20 (a separate Associates account).
// An empty tag gives a plain link, which still works.
// The app never gets a tagged link: Amazon only allows those in an app it has approved. Until it approves ours the
// app links to the book's page here (appBookUrl), where the tagged buttons are (Stephen, 28 Dec 2026).
const TAG = { uk: 'filmmyrun0a-21', us: '' }; // no US Associates account yet (2 Dec 2026)

export const SITE = 'https://filmmyrun.com';
export const AUTHOR = 'Stephen Cousins';

export type Format = 'Paperback' | 'Hardcover' | 'Kindle';

export interface Book {
  slug: string;
  path: string; // the book's page on this site
  title: string;
  subtitle: string;
  // Full R2 URL (a path under public/ also works).
  // Use absoluteCover() anywhere that leaves this site (OG, JSON-LD, the app, the newsletter).
  cover: string;
  blurb: string; // one paragraph for cards and the generic book page
  // price on Amazon UK, only for old app builds' feed: never show it beside a tagged link (Associates rules allow
  // only prices Amazon supplies); isbn is the print ISBN-13 (Kindle editions have none, the ASIN identifies them)
  formats: { format: Format; asin: string; price: string; isbn?: string }[];
  genre: string; // Book JSON-LD genre
  seo: { title: string; description: string }; // <title> (the layout adds " | Film My Run") and meta description, <= 155 chars
  inside?: { points: string[]; note?: string }; // "What's inside" on the generic book page; hand-made pages have their own
}

const COVERS = 'https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/book/covers';

// Best sellers first: lifetime units on KDP Reports > Orders, 28 Dec 2026. Books with no sales yet follow, newest first.
export const books: Book[] = [
  {
    slug: 'parkrun-controversies',
    path: '/book/parkrun-controversies',
    title: 'parkrun Controversies',
    subtitle: "It's not a race. Apparently.",
    cover: `${COVERS}/parkrun-controversies-v2.jpg`,
    blurb:
      "It's a run, not a race. So why does everybody care who came first? Course lengths, the records that came off the website, dogs, buggies, Contra, the milestone t-shirts that used to be free, and every other argument that comes with half a million people every Saturday.",
    formats: [
      { format: 'Paperback', asin: 'B0HTJXRR1V', price: '£9.99', isbn: '9798146969510' },
      { format: 'Hardcover', asin: 'B0HT62YQ9J', price: '£16.99', isbn: '9798146537078' },
      { format: 'Kindle', asin: 'B0HQQ11DSK', price: '£3.99' },
    ],
    genre: 'parkrun history',
    seo: {
      title: "parkrun Controversies: It's Not a Race",
      description:
        "It's a run, not a race. So why does everyone care who came first? Stephen Cousins on parkrun's biggest arguments. Paperback, hardcover and Kindle.",
    },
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
      { format: 'Paperback', asin: 'B0HSXND987', price: '£13.99', isbn: '9798145299823' },
      { format: 'Kindle', asin: 'B0HK8MV2QX', price: '£7.99' },
    ],
    genre: 'Ultramarathon guide',
    seo: {
      title: "It's Only 100 Miles: Ultramarathon Guide",
      description:
        "Stephen Cousins's mid-pack guide to ultramarathons, from your first 50K to 100 miles. Real times, real races and every mistake. Paperback and Kindle.",
    },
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
      { format: 'Paperback', asin: 'B0HSW4S74X', price: '£8.99', isbn: '9798145320862' },
      { format: 'Hardcover', asin: 'B0HT51HC6N', price: '£14.99', isbn: '9798146536064' },
      { format: 'Kindle', asin: 'B0HNWPKXTS', price: '£4.99' },
    ],
    genre: 'Ultra running biography',
    seo: {
      title: "First, You've Got to Finish: Tom Evans & UTMB",
      description:
        'One night, one hundred miles, and the British runner who finally won UTMB. Stephen Cousins on Tom Evans at UTMB 2025. Paperback, hardcover, Kindle.',
    },
  },
  {
    slug: 'runners-what-are-we-like',
    path: '/book/runners-what-are-we-like',
    title: 'Runners',
    subtitle: 'What Are We Like?',
    cover: `${COVERS}/runners-what-are-we-like-v2.jpg`,
    blurb:
      "Thirty runners to collect, each on a bright trading card with a full-colour cartoon, stats out of ten for Speed, Smugness, Nerve and Pong, where to find them and the thing they always say. From the Tree Hugger to Pasta La Vista and the Moving Time Merchant to Never Again (Again). Tick Got One for your mates and Been One for yourself. The perfect stocking filler for anyone who has ever had a wee behind a shed.",
    formats: [
      { format: 'Paperback', asin: 'B0HT9SVM35', price: '£7.99', isbn: '9798146972671' },
      { format: 'Kindle', asin: 'B0HC4LHXFL', price: '£2.99' },
    ],
    genre: 'Running humour',
    seo: {
      // Blurb follows the 7 Dec collect-them-all rebrand (KDP description).
      title: 'Runners: What Are We Like?',
      description:
        'Thirty runners to collect, each on a trading card with a full-colour cartoon. A funny stocking filler by Stephen Cousins. Paperback and Kindle.',
    },
  },
  {
    slug: 'running-trivia',
    path: '/book/running-trivia',
    title: 'Running Trivia',
    subtitle: '500 Questions for Runners, from parkrun to the Olympics',
    cover: `${COVERS}/running-trivia.jpg`,
    blurb:
      'Think you know running? Five hundred questions to settle it. 25 themed rounds of 20 questions, from parkrun and the London Marathon to Bob Graham Rounds, carbon plates, the first sub-two-hour marathon and the history of the mile. Perfect for club quiz nights, long car journeys, rest days and the runner who thinks they know it all.',
    formats: [
      { format: 'Paperback', asin: 'B0HVY8LCK6', price: '£7.99', isbn: '9798151967808' },
      { format: 'Kindle', asin: 'B0HTT5W7LD', price: '£2.99' },
    ],
    genre: 'Quiz and trivia',
    seo: {
      title: 'Running Trivia: 500 Questions for Runners',
      description:
        '500 running trivia questions in 25 themed rounds, from parkrun to the Olympics, with answers and facts. By Stephen Cousins. Paperback and Kindle.',
    },
    inside: {
      points: [
        "Each round's questions sit on one spread with the answers overleaf, so you can read them out without giving anything away",
        'Every answer comes with a fact worth knowing',
        'Questions get harder through each round, and Round 25 is for the experts',
        'Every question checked against official and published sources in November 2026',
      ],
    },
  },
  {
    slug: 'the-interval-bible',
    path: '/book/the-interval-bible',
    title: 'The Interval Bible',
    subtitle: '200 Running Sessions, from Old-School Track to Modern Threshold',
    cover: `${COVERS}/the-interval-bible.jpg`,
    blurb:
      "If you do 6 x 800m every Tuesday, this book is for you. There are 200 interval sessions in here, one to a page. Pick one, go out of the door and do it. The warm-up, the reps, the rests, how hard it should feel and the cool-down are all there, and every session comes in two versions: New to It if you run regularly but haven't done much fast running, and Full Session for the whole thing.",
    formats: [
      { format: 'Paperback', asin: 'B0HXXX7WHK', price: '£14.99', isbn: '9798157045968' },
      { format: 'Kindle', asin: 'B0HXY63GT2', price: '£1.99' },
    ],
    genre: 'Running training',
    seo: {
      title: 'The Interval Bible: 200 Running Sessions',
      description:
        '200 interval sessions for runners, one to a page: track, hills, fartlek, threshold, VO2max and treadmill. By Stephen Cousins. Paperback and Kindle.',
    },
    inside: {
      points: [
        'Old-school track sessions, hills, fartlek, threshold and VO2max',
        'Norwegian singles, and the double threshold they came from',
        'Marathon sessions, trail and ultra sessions, club night games and a chapter for the treadmill',
        '44 new sessions made for this book',
        'A proper warm-up, with drawings of the stretches and drills',
        'A short history of intervals, from Emil Zátopek to now',
        "Lists at the back, so you can find a session by how long you've got or where you are",
      ],
      note: "I'm not a coach. I'm a runner who started late. I ran my first marathon at 42 in 3 hours 43, and at 53 I ran 2:55:42. I didn't invent most of these sessions. They come from coaches, scientists and Olympic champions, and where I know who came up with one, their name is in the book.",
    },
  },
  {
    slug: '100-marathons',
    path: '/book/100-marathons',
    title: '100 Marathons',
    subtitle: 'And Why 100 Is Just a Number',
    cover: `${COVERS}/100-marathons.jpg`,
    blurb:
      "I never joined the 100 Marathon Club. I didn't celebrate my hundredth. I'm not even sure which one it was. This is the story of 101 marathons, by my count, and of the friends who ran them with me and the two we lost. It's about why we keep turning up to the start line long after the PBs have stopped coming.",
    formats: [
      { format: 'Paperback', asin: 'B0HXXJXTJZ', price: '£9.99', isbn: '9798157043841' },
      { format: 'Kindle', asin: 'B0HXYDYJYW', price: '£1.99' },
    ],
    genre: 'Running memoir',
    seo: {
      title: '100 Marathons: A Running Memoir',
      description:
        'The story of 101 marathons, from three miles on Eastbourne seafront to 2:55 in Paris at 53. A running memoir by Stephen Cousins. Paperback and Kindle.',
    },
    inside: {
      points: [
        'Three miles along Eastbourne seafront in 2008, and shattered at the end of it',
        'A first marathon in Paris in 2012, aged 42, in 3 hours 43, and Paris again at 53 in 2:55',
        'Eleven Parises and ten Beachy Heads',
        'Baby food instead of gels',
        'A broken rib, a podium in Kent, three marathons in three days, a pier and the Arctic Circle',
        'My wife Victoria, who went from crutches to Boston to four hundred-mile races in a single year',
        'A lot of friends called Mark',
      ],
    },
  },
  {
    slug: 'legends-of-ultra-running',
    path: '/book/legends-of-ultra-running',
    title: 'Legends of Ultra Running',
    subtitle: 'Fifty runners who went further, from the Victorian six-day races to UTMB',
    cover: `${COVERS}/legends-of-ultra-running.jpg`,
    blurb:
      'Fifty of the greatest ultra runners in history, from the six-day races that packed the halls of London and New York in the 1870s to the mountains of Chamonix, each told through the one race, record or run that made them. Every chapter is a story you can read on its own, and every one ends with one thing you can steal for your own running.',
    formats: [
      { format: 'Paperback', asin: 'B0HWZJF2CX', price: '£12.99', isbn: '9798154379561' },
      { format: 'Hardcover', asin: 'B0HWRBKDBK', price: '£16.99', isbn: '9798153946269' },
      { format: 'Kindle', asin: 'B0HWZDP2ZH', price: '£3.99' },
    ],
    genre: 'Ultra running history',
    seo: {
      title: 'Legends of Ultra Running: 50 Greats',
      description:
        'Fifty of the greatest ultra runners, from the Victorian six-day races to UTMB, told through the race that made each one. By Stephen Cousins. All formats.',
    },
    inside: {
      points: [
        'The Victorian pedestrians who made fortunes walking in circles on sawdust',
        'Comrades, from a war memorial in 1921 to the biggest ultra in the world',
        "Joss Naylor's 72 Lake District tops in 23 hours 11 minutes",
        'Cliff Young, the 61-year-old potato farmer who won Sydney to Melbourne',
        'Gordy Ainsleigh, who ran a 100-mile horse race without a horse, and started Western States',
        'Ann Trason, Yiannis Kouros, Bruce Fordyce, Scott Jurek and Kilian Jornet',
        'Courtney Dauwalter, Jasmin Paris at the Barkley, and Tom Evans at UTMB',
      ],
      note: "This isn't fifty potted biographies. Every chapter is a story you can read on its own, every time is checked against the results and the reports written on the day, and every chapter ends with one thing you can steal for your own running.",
    },
  },
  {
    slug: 'how-i-ran-a-sub-3-marathon',
    path: '/book/how-i-ran-a-sub-3-marathon',
    title: 'How I Ran a Sub-3 Marathon',
    subtitle: 'Every Session of My Paris Training Block, at 53',
    cover: `${COVERS}/how-i-ran-a-sub-3-marathon.jpg`,
    blurb:
      "My first marathon was Paris in 2012, in 3:43:25. My eleventh Paris, in April 2023, was 2:55:42. I was 53. This is the last thirteen weeks of those eleven years, when everything went right for once: every run of the block, week by week, straight from Strava, and a plan you can make your own.",
    formats: [
      { format: 'Paperback', asin: 'B0HW5FXX5V', price: '£8.99', isbn: '9798152634884' },
      { format: 'Kindle', asin: 'B0HW4LD4WB', price: '£4.99' },
    ],
    genre: 'Marathon training',
    seo: {
      title: 'How I Ran a Sub-3 Marathon at 53',
      description:
        "Every session of Stephen Cousins's 13-week Paris block, from 3:43 to 2:55:42 at 53. A sub-3 marathon plan from a club runner. Paperback and Kindle.",
    },
    inside: {
      points: [
        'Every run of the block, week by week, straight from Strava. Nothing tidied up',
        'Two hard sessions a week, and a lot of very slow running. Nearly two minutes a kilometre slower than race pace',
        'The treadmill intervals I ran live on Zwift, with 30 people waiting for me to press start',
        'Running to feel, not to the watch, and the friend who told me to try it',
        'Manchester two weeks later, and how not to do it',
        'Goodwood 2020, my first sub-3, side by side with Paris',
        'A plan you can make your own, with "Other ways to get there" boxes for the runners who did it differently',
      ],
      note: "I'm not a coach. I'm not especially talented. I'm a bloke from Worthing who likes running a bit too much.",
    },
  },
  {
    slug: 'runners-word-search',
    path: '/book/runners-word-search',
    title: "Runners' Word Search",
    subtitle: '100 Puzzles for Rest Days',
    cover: `${COVERS}/runners-word-search.jpg`,
    blurb:
      "A hundred word searches for runners, packed with the language of training, racing and rest days. From race day and fell running to kit, injuries, marshals' shouts and running excuses: 1,710 words and not one of them repeated, plus a bonus Film My Run puzzle. The perfect stocking filler for the runner who needs something to do on a rest day.",
    formats: [{ format: 'Paperback', asin: 'B0HV1TPC4F', price: '£6.99', isbn: '9798149249831' }],
    genre: 'Puzzle book',
    seo: {
      title: "Runners' Word Search: 100 Puzzles",
      description:
        'A hundred running-themed word searches for rest days: 1,710 words, none repeated, plus a bonus Film My Run puzzle. Paperback by Stephen Cousins.',
    },
  },
];

export const bookBySlug = (slug: string) => books.find((b) => b.slug === slug);

export function amazonUrl(asin: string, store: 'uk' | 'us') {
  const host = store === 'uk' ? 'www.amazon.co.uk' : 'www.amazon.com';
  return `https://${host}/dp/${asin}${TAG[store] ? `?tag=${TAG[store]}` : ''}`;
}

/** The book's canonical URL. */
export const bookUrl = (b: Book) => `${SITE}${b.path}`;

/** The book's page for someone coming from the app: BuyButtons hides Kindle there (App Review 3.1.1). */
export const appBookUrl = (b: Book) => `${bookUrl(b)}?from=app`;

/** The cover as an absolute URL (local covers resolve against filmmyrun.com). */
export const absoluteCover = (b: Book) => (b.cover.startsWith('http') ? b.cover : `${SITE}${b.cover}`);

const liveFormats = (b: Book) => b.formats.filter((f) => f.asin);

/** The book a link points at (any host, query or trailing slash), or undefined for someone else's. */
export function bookByLink(url: string): Book | undefined {
  try {
    const path = new URL(url, SITE).pathname.replace(/\/$/, '');
    return books.find((b) => b.path === path);
  } catch {
    return undefined;
  }
}

/**
 * The cover to show now. Newsletter drafts keep their own copy of the link, so a draft made before a new cover
 * went up would show the old one (issue 57). A picture from anywhere but our covers folder was chosen by hand: kept.
 */
export function currentCover(url: string, saved?: string): string | undefined {
  const b = bookByLink(url);
  return b && saved?.startsWith(COVERS) ? absoluteCover(b) : saved;
}

/** Every cover is 562x900. */
const COVER_SIZE = { width: 562, height: 900 };

/**
 * Title, description, canonical, Open Graph and Twitter for a book page. A page-level openGraph or twitter
 * replaces the root layout's wholesale, so siteName and locale go in here too.
 */
export function bookMetadata(b: Book): Metadata {
  const url = bookUrl(b);
  const image = { url: absoluteCover(b), ...COVER_SIZE, alt: `Cover of ${b.title} by ${AUTHOR}` };
  const isbn = liveFormats(b).find((f) => f.isbn)?.isbn;
  return {
    title: b.seo.title,
    description: b.seo.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'book',
      url,
      title: b.seo.title,
      description: b.seo.description,
      siteName: 'Film My Run',
      locale: 'en_GB',
      images: [image],
      authors: [AUTHOR],
      ...(isbn ? { isbn } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: b.seo.title,
      description: b.seo.description,
      images: [image.url],
    },
  };
}

const SCHEMA_FORMAT: Record<Format, string> = {
  Paperback: 'https://schema.org/Paperback',
  Hardcover: 'https://schema.org/Hardcover',
  Kindle: 'https://schema.org/EBook',
};

/** Book JSON-LD: live formats only, no prices and no ratings (stale prices in structured data cause warnings). */
export function bookJsonLd(b: Book) {
  const url = bookUrl(b);
  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': `${url}#book`,
    name: b.title,
    alternateName: `${b.title}: ${b.subtitle}`,
    author: { '@type': 'Person', name: AUTHOR },
    publisher: { '@id': `${SITE}/#organization` },
    inLanguage: 'en-GB',
    genre: b.genre,
    image: absoluteCover(b),
    description: b.seo.description,
    url,
    workExample: liveFormats(b).map((f) => ({
      '@type': 'Book',
      bookFormat: SCHEMA_FORMAT[f.format],
      ...(f.isbn ? { isbn: f.isbn } : { identifier: f.asin }),
      potentialAction: { '@type': 'ReadAction', target: `https://www.amazon.co.uk/dp/${f.asin}` },
    })),
  };
}

/** Home > Books > the book. */
export function bookBreadcrumbJsonLd(b: Book) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Books', item: `${SITE}/books` },
      { '@type': 'ListItem', position: 3, name: b.title, item: bookUrl(b) },
    ],
  };
}

/** The /books listing as an ItemList of the book pages. */
export function booksItemListJsonLd(list: Book[] = books) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Books by ${AUTHOR}`,
    url: `${SITE}/books`,
    itemListElement: list.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: bookUrl(b), name: b.title })),
  };
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so no string can close the tag. */
export const jsonLdHtml = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');
