// Centurion Race Live checkpoint pushes: a 60-second tick (instrumentation.ts) reads each followed race's live file
// from R2 (written every 2 minutes by ../centurion-app tools/fetch_live.py on the Hetzner cron), records every
// checkpoint time in centurion_push_sent, and pushes the new ones to phones following that runner.
// The first read of a race only records, so a restart or a new race never sends a backlog.
import { prisma } from '@/lib/db';
import { isDeadToken, openApns, type ApnsConfig, type ApnsEnvironment, type ApnsSession } from './apns';

export const CENTURION_TOPIC = 'com.filmmyrun.centurion2';
const LIVE_BASE = 'https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/centurion/data/live/';

interface Checkpoint { name: string; mile: number }
/** [bib, name, category, overall, genderPos, categoryPos, splits, status] as fetch_live.py writes it. */
type Runner = [string | null, string, string | null, number | null, number | null, number | null, (number | null)[], string?];
export interface LiveFile { code?: string; checkpoints: Checkpoint[]; runners: Runner[] }

export interface Arrival { runner: string; name: string; checkpoint: number; text: string }

const ordinal = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
const hms = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Every checkpoint time in the file, worded as the app words its own alerts (Replay.liveArrivals). */
export function arrivals(f: LiveFile): Arrival[] {
  const out: Arrival[] = [];
  const last = f.checkpoints.length - 1;
  for (const r of f.runners) {
    r[6].forEach((s, i) => {
      if (s == null || i > last) return;
      const place = f.runners.filter((o) => o[6][i] != null && (o[6][i] as number) < s).length + 1;
      const cp = f.checkpoints[i];
      out.push({
        runner: r[0] ?? r[1], name: r[1], checkpoint: i,
        text: i === last ? `${r[1]} finished in ${hms(s)}, ${ordinal(place)}.`
          : `${r[1]} reached ${cp.name}, mile ${cp.mile.toFixed(1)}, in ${ordinal(place)}.`,
      });
    });
  }
  return out;
}

export interface CenturionDevice { token: string; environment: string; followed: string[] }

export interface CenturionPushDeps {
  races(): Promise<string[]>;
  file(race: string): Promise<LiveFile | null>;
  /** Records the arrivals; returns the ones not seen before, and whether the race had any rows already. */
  claim(race: string, a: Arrival[]): Promise<{ fresh: Arrival[]; seeded: boolean }>;
  devices(race: string): Promise<CenturionDevice[]>;
  send(d: CenturionDevice, payload: object): Promise<{ status: number; reason?: string }>;
  markDead(token: string): Promise<void>;
  finish?(): void;
}

export async function runCenturionPush(deps: CenturionPushDeps) {
  let sent = 0, failures = 0;
  try {
    for (const race of await deps.races()) {
      const f = await deps.file(race);
      if (!f || f.code && !race.startsWith(`${f.code}-`)) continue;
      const { fresh, seeded } = await deps.claim(race, arrivals(f));
      if (!seeded || fresh.length === 0) continue;
      const devices = await deps.devices(race);
      for (const a of fresh) {
        for (const d of devices.filter((d) => d.followed.includes(a.name))) {
          const payload = { aps: { alert: { title: f.code ?? 'Centurion', body: a.text }, sound: 'default' }, tab: 2 };
          try {
            const r = await deps.send(d, payload);
            if (r.status === 200) sent++;
            else { failures++; if (isDeadToken(r.status, r.reason)) await deps.markDead(d.token); }
          } catch { failures++; }
        }
      }
    }
  } finally { deps.finish?.(); }
  return { sent, failures };
}

export function prismaCenturionPushDeps(now: Date, config: ApnsConfig): CenturionPushDeps {
  const c = { ...config, topic: CENTURION_TOPIC };
  const sessions = new Map<ApnsEnvironment, ApnsSession>();
  const session = (e: ApnsEnvironment) => sessions.get(e) ?? sessions.set(e, openApns(c, e)).get(e)!;
  return {
    async races() {
      // A phone not heard from for 5 days has finished with its race: delete it (the privacy page says so).
      await prisma.centurion_push.deleteMany({ where: { updated_at: { lt: new Date(now.getTime() - 5 * 86_400_000) } } });
      const rows = await prisma.centurion_push.findMany({
        where: { invalid_at: null, updated_at: { gt: new Date(now.getTime() - 5 * 86_400_000) } },
        select: { race: true }, distinct: ['race'],
      });
      return rows.map((r) => r.race);
    },
    async file(race) {
      try {
        const r = await fetch(`${LIVE_BASE}${race}.json?t=${now.getTime()}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        return r.ok ? ((await r.json()) as LiveFile) : null;
      } catch { return null; }
    },
    async claim(race, a) {
      const seeded = (await prisma.centurion_push_sent.count({ where: { race } })) > 0;
      if (a.length === 0) return { fresh: [], seeded };
      const rows = await prisma.$queryRaw<{ runner: string; checkpoint: number }[]>`
        INSERT INTO centurion_push_sent (race, runner, checkpoint)
        SELECT ${race}, * FROM unnest(${a.map((x) => x.runner)}::text[], ${a.map((x) => x.checkpoint)}::int[])
        ON CONFLICT DO NOTHING RETURNING runner, checkpoint`;
      const got = new Set(rows.map((r) => `${r.runner}|${r.checkpoint}`));
      return { fresh: a.filter((x) => got.has(`${x.runner}|${x.checkpoint}`)), seeded };
    },
    async devices(race) {
      return prisma.centurion_push.findMany({ where: { race, invalid_at: null }, select: { token: true, environment: true, followed: true } });
    },
    send(d, payload) {
      return session(d.environment as ApnsEnvironment).send(d.token, payload, { expiration: Math.floor(now.getTime() / 1000) + 3600 });
    },
    async markDead(token) { await prisma.centurion_push.update({ where: { token }, data: { invalid_at: now } }); },
    finish() { for (const s of sessions.values()) s.close(); },
  };
}
