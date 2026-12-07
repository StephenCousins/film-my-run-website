/**
 * Stops the weekly newsletter picking two news stories about the same thing (7 Dec 2026: two
 * write-ups of Cheptegei's Shanghai Marathon win sat side by side in "This Week in Running").
 *
 * No AI involved: two stories count as the same event when their titles share at least two
 * "distinctive" words, meaning names of people and places rather than everyday running words
 * like "marathon", "wins" or "record".
 */

export type StoryText = { title: string; excerpt?: string | null };

// Everyday English words that say nothing about which event a story is about.
const STOPWORDS = [
  'the', 'and', 'for', 'with', 'from', 'after', 'over', 'into', 'onto', 'his', 'her', 'their', 'its', 'this', 'that',
  'these', 'those', 'are', 'was', 'were', 'has', 'have', 'had', 'been', 'being', 'not', 'but', 'who', 'what', 'why',
  'how', 'when', 'where', 'out', 'off', 'again', 'more', 'most', 'than', 'then', 'new', 'now', 'just', 'still',
  'year', 'years', 'day', 'days', 'week', 'weeks', 'make', 'makes', 'made', 'get', 'gets', 'got', 'one', 'two',
  'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'all', 'can', 'will', 'says', 'said', 'set',
  'sets', 'top', 'back', 'last', 'next', 'big', 'via', 'amid', 'ahead', 'under', 'despite', 'between', 'need', 'needs',
];

// Running words that turn up in stories about completely different events.
const RUNNING_WORDS = [
  'marathon', 'marathons', 'half', 'race', 'races', 'racing', 'run', 'runs', 'running', 'runner', 'runners', 'ran',
  'win', 'wins', 'won', 'winner', 'winners', 'winning', 'victory', 'victories', 'first', 'second', 'third',
  'record', 'records', 'title', 'titles', 'take', 'takes', 'took', 'claim', 'claims', 'claimed', 'break', 'breaks',
  'broke', 'world', 'course', 'debut', 'time', 'times', 'ultra', 'trail', 'trails', 'mile', 'miles', 'men', 'women',
  'mens', 'womens', 'champion', 'champions', 'championship', 'championships', 'athletics', 'athlete', 'athletes',
  'event', 'events', 'final', 'finals', 'best', 'fastest', 'fast', 'gold', 'silver', 'bronze', 'medal', 'medals',
  'team', 'elite', 'finish', 'finishes', 'finished', 'personal', 'national', 'cross', 'country', 'road', 'track',
  'field', 'season', 'star', 'stars', 'leads', 'lead', 'beat', 'beats', 'mark', 'clocks',
];

const IGNORE = new Set([...STOPWORDS, ...RUNNING_WORDS]);

/** The words in a piece of text that could tell one event from another, e.g. "cheptegei", "shanghai". */
export function distinctiveWords(text: string): Set<string> {
  const plain = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // é -> e, so "Zürich" and "Zurich" match
    .toLowerCase()
    .replace(/['’]s\b/g, '') // "Cheptegei's" -> "cheptegei"
    .replace(/[^a-z0-9]+/g, ' ');
  const words = plain.split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !IGNORE.has(w));
  return new Set(words);
}

function sharedCount(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

/** Two shared distinctive words (a name and a place, say) is enough to call it the same event. */
const MIN_SHARED = 2;

/**
 * True when two stories look like they are about the same event.
 * Mainly the titles; the excerpt only helps when each title also matches the other story's title plus excerpt,
 * so a long excerpt full of common names can't link two unrelated stories on its own.
 */
export function looksLikeSameEvent(a: StoryText, b: StoryText): boolean {
  const titleA = distinctiveWords(a.title);
  const titleB = distinctiveWords(b.title);
  if (sharedCount(titleA, titleB) >= MIN_SHARED) return true;
  if (!a.excerpt && !b.excerpt) return false;
  const fullA = distinctiveWords(`${a.title} ${a.excerpt ?? ''}`);
  const fullB = distinctiveWords(`${b.title} ${b.excerpt ?? ''}`);
  return sharedCount(titleA, fullB) >= MIN_SHARED && sharedCount(titleB, fullA) >= MIN_SHARED;
}

/** Walks the list in order and keeps a story only if it isn't the same event as one already kept, up to n. */
export function pickDistinctStories<T extends StoryText>(stories: T[], n: number): T[] {
  const kept: T[] = [];
  for (const s of stories) {
    if (kept.length >= n) break;
    if (!kept.some((k) => looksLikeSameEvent(k, s))) kept.push(s);
  }
  return kept;
}

/**
 * The newsletter's news pick: the newest stories not sent in recent issues, never two about the same event.
 * If that leaves fewer than n, it falls back (as before) to the newest stories whether sent before or not,
 * still skipping same-event repeats.
 */
export function chooseNewsStories<T extends StoryText>(all: T[], isFresh: (s: T) => boolean, n = 3): T[] {
  const fresh = pickDistinctStories(all.filter(isFresh), n);
  return fresh.length >= n ? fresh : pickDistinctStories(all, n);
}
