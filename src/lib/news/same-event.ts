import { completeJsonClaudeFirst } from '@/lib/llm';
import { GROUP_MODEL } from './models';
import type { Bundle } from './types';

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['sameAs'],
  properties: { sameAs: { type: 'integer' } },
};

/**
 * The cheap model route the sorter uses (Sonnet 5.5 on the Claude key, then Claude Code, then
 * GROUP_MODEL on OpenRouter). It is a short yes/no question, so it doesn't need Opus.
 */
type SameEventCall = typeof completeJsonClaudeFirst;
const sameEventCall: SameEventCall = (opts, run) => completeJsonClaudeFirst({ ...opts, label: 'same-event' }, run);

/**
 * Is this picked bundle about the same event as a story we already have: one published or held
 * in the last 14 days, or one this run has just published? Returns the matching title, or null.
 * The grouper can split one event in two (7 Dec 2026: two Cheptegei Shanghai Marathon stories a
 * minute apart), and nothing else compares a bundle with the stories published earlier in the same run.
 * No titles: no call. If the check fails it says null, so the day's story still goes out.
 */
export async function sameEventAs(b: Bundle, titles: string[], call: SameEventCall = sameEventCall): Promise<{ match: string | null; costUsd: number }> {
  if (titles.length === 0) return { match: null, costUsd: 0 };
  const candidate = [b.headline, ...b.items.map((i) => i.title)].filter(Boolean).map((t) => `- ${t}`).join('\n');
  const prompt = `We are about to write a running news story. Does it report the same event or development as any story we already have?
The same race result told by different sites, or from a different angle (the men's and women's races of one event, the winner's story and the runner-up's), is the SAME.
NOT the same: a follow-up with genuinely new news (a result after a preview, an arrest after an accident), or a different race or event, even on the same weekend.
"sameAs": the number of the matching story, or 0 if none match.

The new story (headline, then the reports it is based on):
${candidate}

Stories we already have:
${titles.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
  try {
    const r = await call<{ sameAs: number }>({ model: GROUP_MODEL, prompt, maxTokens: 200, schemaName: 'same_event', schema: SCHEMA, label: 'same-event' });
    const n = r.data?.sameAs;
    if (r.data === null || r.data === undefined) console.warn(`same-event check for "${b.headline}": reply unreadable, publishing anyway`);
    const match = typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= titles.length ? titles[n - 1] : null;
    return { match, costUsd: r.costUsd };
  } catch (e) {
    console.warn(`same-event check for "${b.headline}" failed (${e instanceof Error ? e.message : String(e)}), publishing anyway`);
    return { match: null, costUsd: 0 };
  }
}
