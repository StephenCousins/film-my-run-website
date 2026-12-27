export const NEWS_CONFIG = {
  windowDays: 14,
  maxStoriesPerRun: 4,
  /**
   * 0.8 since 12 Dec 2026. 0.9 was set for Gemini, which scored real news 0.9+. Sonnet 5.5 (the sorter
   * since 19 Nov) gives rounder, lower scores (mostly 0.6/0.8/0.85), so 0.9 passed 6% of items against 18%
   * before; the importance floor and the 4-a-day cap still apply after this.
   * Sonnet 5.6 (27 Dec 2026) is surer of real news (0.85-0.97), and 0.8 still let no non-news through in a 74-item test.
   */
  newsThreshold: 0.8,
  borderlineFrom: 0.5,
  /**
   * Raised from £10 on 19 Nov 2026 (Stephen). OpenRouter (paid) spend only, news_runs.cost_usd:
   * the Claude API key has its own budget below, and Claude Code on the subscription costs $0.
   */
  monthlyCeilingGbp: 15,
  /**
   * The Claude API key's own monthly budget, news_runs.claude_cost_usd (19 Nov 2026, Stephen: "I get
   * a $100 free monthly spend on my Claude API key as part of my Claude Subscription. We can use all
   * of that before the fallback to OpenRouter."). Reached, the key is skipped for the rest of the run.
   * The website shares the credit unseen; llm.ts also falls through when Anthropic says it's used up.
   */
  claudeCreditMonthlyUsd: 100,
  usdPerGbp: 1.27,
  imageWidth: 1200,
  imageHeight: 675,
  minSourceImageWidth: 800,
  nearCopyWords: 10,
  /** Rounds of edits a draft gets to pass the checks before it is not published (never held, Stephen 27 Sep). */
  fixRounds: 3,
  /** A story loses a point of importance for every this many days since its newest report. */
  fadeEveryDays: 2,
  /** Waiting longer than this, a story is dropped unless it scores bigStory or more. */
  staleAfterDays: 4,
  bigStory: 8,
  /** Below this (after fading) a story is not worth a slot: quiet days were filling up with other countries' domestic news (Stephen, 10 Nov 2026). */
  minImportance: 3,
  /**
   * At or above this importance a story gets the deep research step: more coverage searched
   * (results pages, race reports, interviews) whatever it already has (Stephen, 13 Dec 2026).
   */
  deepResearchImportance: 7,
  /** The run's top story is written and checked by this model on the API credit (Stephen, 13 Dec 2026); the usual writer if it fails. */
  topStoryWriter: 'claude-fable-5-2:high',
  /** Feeds that can back up a story but never lead one. */
  referenceOnlySources: ['Marathon Investigation'] as readonly string[],
} as const;

/**
 * Not news reports, whatever a search says. Bare domains, subdomains included: the Claude
 * web search takes them as `blocked_domains`, and moreCoverage filters on them as well.
 */
export const NOT_NEWS_DOMAINS: readonly string[] = [
  'youtube.com', 'youtu.be', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com',
  'strava.com', 'reddit.com', 'wikipedia.org', 'linkedin.com',
];
