import { MUST_COVER, type Edition, type MustCoverEvent } from '../must-cover';
import type { RaceKind } from './tags';

export const PREVIEW_DAYS_BEFORE = 2;
export const ROUNDUP_DAYS = [1, 2, 3, 4, 5];
export const WINDOW_ROUNDUP_DAYS = 14;
/** Previews whose due window opened before this day are skipped: the feature did not exist yet. */
export const LAUNCH_DATE = '2026-12-09';

const DAY = 86_400_000;
const londonFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' });
const londonDay = (d: Date) => londonFmt.format(d); // YYYY-MM-DD
const dayNum = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;

/** London days from an edition's end to `now` (negative while it is still on or ahead). */
export const daysAfterEnd = (now: Date, edition: Edition) => dayNum(londonDay(now)) - dayNum(edition.end);

export function dueEditions(
  now: Date,
  tagged: { event: string; edition: string; kind: RaceKind }[],
  events: MustCoverEvent[] = MUST_COVER,
): { event: MustCoverEvent; edition: Edition; kind: RaceKind }[] {
  const today = dayNum(londonDay(now));
  const done = new Set(tagged.map((t) => `${t.event}|${t.edition}|${t.kind}`));
  const out: { event: MustCoverEvent; edition: Edition; kind: RaceKind; key: number }[] = [];
  for (const event of events) {
    if (event.topic !== 'trail_ultra') continue;
    for (const edition of event.editions) {
      const until = dayNum(edition.start) - today;
      const since = today - dayNum(edition.end);
      const isWindow = edition.status === 'window';
      const id = (k: RaceKind) => (edition.covered?.[k] ? 'covered' : `${event.name}|${edition.start}|${k}`);
      done.add('covered');
      if (!isWindow && until > 0 && until <= PREVIEW_DAYS_BEFORE && !done.has(id('preview'))
          && dayNum(edition.start) - PREVIEW_DAYS_BEFORE >= dayNum(LAUNCH_DATE))
        out.push({ event, edition, kind: 'preview', key: until });
      const days = isWindow ? Array.from({ length: WINDOW_ROUNDUP_DAYS }, (_, i) => i + 1) : ROUNDUP_DAYS;
      if (days.includes(since) && !done.has(id('roundup')))
        out.push({ event, edition, kind: 'roundup', key: since });
    }
  }
  return out.sort((a, b) => a.key - b.key).map(({ key: _k, ...r }) => r);
}
