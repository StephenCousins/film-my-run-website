import { describe, it, expect } from 'vitest';
import { distinctiveWords, looksLikeSameEvent, pickDistinctStories, chooseNewsStories } from './same-event';

const t = (title: string, excerpt?: string) => ({ title, excerpt });

// The pair that went out together in the 7 Dec 2026 issue.
const SHANGHAI_A = t("Cheptegei takes first marathon win in humid Shanghai as Tele claims women's race");
const SHANGHAI_B = t('Joshua Cheptegei wins Shanghai Marathon for first victory over 26.2 miles');

describe('distinctiveWords', () => {
  it('keeps names and places, drops running words, accents and possessives', () => {
    expect([...distinctiveWords("Joshua Cheptegei's Zürich Marathon win")].sort()).toEqual(['cheptegei', 'joshua', 'zurich']);
  });
});

describe('looksLikeSameEvent', () => {
  it('matches the two Shanghai stories', () => {
    expect(looksLikeSameEvent(SHANGHAI_A, SHANGHAI_B)).toBe(true);
  });

  it.each([
    [
      'Doha Marathon promoted to World Athletics Platinum Label for 2027',
      'Ngetich wins on marathon debut and Deriba runs 2:03:11 in a wet Valencia',
    ],
    [
      'Hannah Gapes breaks course record to win NCAA cross country title',
      'Megan Keith and Tomer Tarragano win again in Liverpool',
    ],
    [
      'Fourteen French runners held in Chile after sponsor video filmed on giant dune',
      'Kenyan athletes need three unannounced doping tests to make the Beijing team',
    ],
    [SHANGHAI_A.title, 'Ngetich wins on marathon debut and Deriba runs 2:03:11 in a wet Valencia'],
  ])('does not match unrelated stories: %s / %s', (a, b) => {
    expect(looksLikeSameEvent(t(a), t(b))).toBe(false);
  });

  it('uses the excerpt when the titles alone are too short to tell', () => {
    const a = t('Cheptegei delivers in Shanghai', 'Joshua Cheptegei won on Sunday.');
    const b = t('Joshua Cheptegei breaks through', 'The Ugandan finally won in Shanghai.');
    expect(looksLikeSameEvent(t(a.title), t(b.title))).toBe(false); // titles share only "cheptegei"
    expect(looksLikeSameEvent(a, b)).toBe(true);
  });

  it('does not link two stories through their excerpts alone', () => {
    const a = t('Doha gets Platinum Label', 'Kipchoge and Kiplagat were both at the launch.');
    const b = t('Valencia weather warning', 'Kipchoge and Kiplagat are entered.');
    expect(looksLikeSameEvent(a, b)).toBe(false);
  });
});

describe('pickDistinctStories', () => {
  it('skips a same-event story and fills from the next one', () => {
    const list = [SHANGHAI_A, SHANGHAI_B, t('Megan Keith and Tomer Tarragano win again in Liverpool'), t('Doha gets Platinum Label')];
    expect(pickDistinctStories(list, 3)).toEqual([list[0], list[2], list[3]]);
  });
});

describe('chooseNewsStories', () => {
  const liverpool = t('Megan Keith and Tomer Tarragano win again in Liverpool');
  const doha = t('Doha Marathon promoted to World Athletics Platinum Label');
  const valencia = t('Ngetich wins on marathon debut and Deriba runs 2:03:11 in a wet Valencia');

  it('takes the newest fresh stories, skipping a same-event repeat', () => {
    const all = [SHANGHAI_A, SHANGHAI_B, liverpool, doha, valencia];
    expect(chooseNewsStories(all, () => true)).toEqual([SHANGHAI_A, liverpool, doha]);
  });

  it('falls back to already-sent stories when too few fresh ones are left, still without repeats', () => {
    const all = [SHANGHAI_A, SHANGHAI_B, liverpool, doha];
    const fresh = new Set([SHANGHAI_A, SHANGHAI_B]);
    expect(chooseNewsStories(all, (s) => fresh.has(s))).toEqual([SHANGHAI_A, liverpool, doha]);
  });

  it('returns fewer than three rather than two stories about the same event', () => {
    expect(chooseNewsStories([SHANGHAI_A, SHANGHAI_B], () => true)).toEqual([SHANGHAI_A]);
  });
});
