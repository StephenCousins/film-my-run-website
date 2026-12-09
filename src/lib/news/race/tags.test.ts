import { describe, it, expect, vi, beforeEach } from 'vitest';

const { update, findMany } = vi.hoisted(() => ({ update: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { news_stories: { update, findMany } } }));

import { tagRaceStory, raceTagsFor } from './tags';

beforeEach(() => vi.clearAllMocks());

describe('tagRaceStory', () => {
  it('returns true when the update succeeds', async () => {
    update.mockResolvedValue({});
    expect(await tagRaceStory(5, 'utmb', '2026-08-28', 'preview')).toBe(true);
    expect(update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { race_event: 'utmb', race_edition: '2026-08-28', race_kind: 'preview' },
    });
  });
  it('returns false on P2002 (already tagged)', async () => {
    update.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    expect(await tagRaceStory(5, 'utmb', '2026-08-28', 'preview')).toBe(false);
  });
  it('rethrows other errors', async () => {
    update.mockRejectedValue(new Error('boom'));
    await expect(tagRaceStory(5, 'utmb', '2026-08-28', 'preview')).rejects.toThrow('boom');
  });
});

describe('raceTagsFor', () => {
  it('maps rows', async () => {
    findMany.mockResolvedValue([{ id: 9, race_event: 'utmb', race_edition: '2026-08-28', race_kind: 'roundup' }]);
    expect(await raceTagsFor(['utmb'])).toEqual([
      { event: 'utmb', edition: '2026-08-28', kind: 'roundup', storyId: 9 },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { race_event: { in: ['utmb'] } },
      select: { id: true, race_event: true, race_edition: true, race_kind: true },
    });
  });
});
