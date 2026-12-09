// Post a finished video to @filmmyrun as a Reel (shown in the feed too). Stephen's own shorts.
// Needs the META_ secrets, so run it via the "Instagram reel" workflow:
//   gh workflow run instagram-reel.yml -f video_url=<public mp4 on R2> -f caption="..."
// The account lock (verifyAccountLock) runs first: nothing posts unless the accounts are Film My Run's.
import { metaCredentials, postReelToInstagram, verifyAccountLock } from '@/lib/social/meta';

(async () => {
  const [videoUrl, caption] = [process.env.VIDEO_URL ?? '', process.env.CAPTION ?? ''];
  if (!/^https:\/\//.test(videoUrl)) throw new Error('VIDEO_URL must be a public https URL');
  const creds = metaCredentials();
  if (!creds) throw new Error('Meta settings not set');
  const lock = await verifyAccountLock(creds);
  if (!lock.ok) throw new Error(lock.reason);
  const r = await postReelToInstagram(creds, videoUrl, caption);
  if (!r.ok) throw new Error(r.error);
  console.log(`POSTED: ${r.url ?? r.id}`);
})().catch((e) => { console.error(`FAILED: ${e instanceof Error ? e.message : e}`); process.exit(1); });
