import { prisma } from '@/lib/db';

export type RaceKind = 'preview' | 'roundup';

/** Tag a story as the preview/roundup of one race edition. False when that edition+kind is already tagged. */
export async function tagRaceStory(
  storyId: number,
  event: string,
  edition: string,
  kind: RaceKind,
): Promise<boolean> {
  try {
    await prisma.news_stories.update({
      where: { id: storyId },
      data: { race_event: event, race_edition: edition, race_kind: kind },
    });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return false;
    throw e;
  }
}

export async function raceTagsFor(
  events: string[],
): Promise<{ event: string; edition: string; kind: RaceKind; storyId: number }[]> {
  const rows = await prisma.news_stories.findMany({
    where: { race_event: { in: events } },
    select: { id: true, race_event: true, race_edition: true, race_kind: true },
  });
  return rows.map((r) => ({
    event: r.race_event as string,
    edition: r.race_edition as string,
    kind: r.race_kind as RaceKind,
    storyId: r.id,
  }));
}
