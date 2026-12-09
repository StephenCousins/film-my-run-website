import { execFileSync } from 'node:child_process';

export interface Figure { url: string; alt: string; caption: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Body figures go after the first paragraph, in order; one whose url is already in the content is skipped. */
export function insertFigures(content: string, figures: Figure[]): string {
  const html = figures
    .filter((f) => !content.includes(f.url))
    .map((f) => `<figure><img src="${esc(f.url)}" alt="${esc(f.alt)}" />${f.caption ? `<figcaption>${esc(f.caption)}</figcaption>` : ''}</figure>`)
    .join('\n');
  if (!html) return content;
  const i = content.indexOf('</p>');
  return i < 0 ? `${content}\n${html}` : `${content.slice(0, i + 4)}\n${html}${content.slice(i + 4)}`;
}

const PHOTO_SKIPS = ['no photo', 'branded fallback', 'photo too small'];

/** After real photos land: post only if there is no social row, or it was skipped for a photo reason. */
export function shouldPostAfterPhotos(row: { status: string; reason: string | null } | null): boolean {
  if (!row) return true;
  return row.status === 'skipped' && !!row.reason && PHOTO_SKIPS.some((p) => row.reason!.startsWith(p));
}

type Run = (cmd: string, args: string[]) => void;
const sh: Run = (cmd, args) => { execFileSync(cmd, args, { stdio: 'inherit' }); };

/** Dispatch the social-post workflow against the race allowance (the script clears a skipped row first). */
export function triggerRacePost(storyId: number, run: Run = sh): void {
  run('gh', ['workflow', 'run', 'social-post.yml', '-f', `story_id=${storyId}`, '-f', 'cap=race']);
}
