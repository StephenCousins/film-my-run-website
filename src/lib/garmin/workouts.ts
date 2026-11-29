/**
 * Planned sessions to the runner's watch (Garmin Training API, 29 Nov 2026).
 * Plans are generated in the app, so the app sends the session as plain steps;
 * this file checks them (the app is a client, so the body is untrusted), turns
 * them into Garmin's workout format, creates the workout and schedules it on
 * the session's date. Garmin Connect then syncs it to the watch.
 *
 * Endpoint paths and the workout JSON follow Garmin's Training API V2 docs;
 * check them against the Developer Portal's copy if a send starts failing.
 */
import { z } from 'zod';

const API = 'https://apis.garmin.com';
export const WORKOUT_URL = `${API}/workoutportal/workout/v2`;
export const SCHEDULE_URL = `${API}/training-api/schedule/`;

const zone = z.enum(['walk', 'recovery', 'easy', 'steady', 'tempo', 'interval', 'strides', 'race']);
const step = z.object({
  minutes: z.number().positive().max(600),
  zone,
  recovery: z.boolean().optional(),
  // Seconds per km; both or neither. 2:00 to 20:00 /km covers every runner and walker.
  fastSecPerKm: z.number().min(120).max(1200).optional(),
  slowSecPerKm: z.number().min(120).max(1200).optional(),
});
const repeat = z.object({ repeat: z.number().int().min(2).max(50), steps: z.array(step).min(1).max(4) });

export const workoutInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string().trim().min(1).max(60),
  description: z.string().max(500).optional(),
  steps: z.array(z.union([repeat, step])).min(1).max(30),
  /** The workout this session was sent as before: deleted first, so a resend never leaves two on the watch. */
  replaceWorkoutId: z.union([z.string(), z.number()]).optional(),
});
export type WorkoutInput = z.infer<typeof workoutInput>;
type Step = z.infer<typeof step>;

function intensity(s: Step, inRepeat: boolean) {
  if (s.recovery) return 'RECOVERY';
  if (s.zone === 'walk' || s.zone === 'recovery') return 'RECOVERY';
  return inRepeat ? 'INTERVAL' : 'ACTIVE';
}

function garminStep(s: Step, order: number, inRepeat: boolean) {
  const pace = s.fastSecPerKm && s.slowSecPerKm && s.fastSecPerKm <= s.slowSecPerKm;
  return {
    type: 'WorkoutStep',
    stepOrder: order,
    intensity: intensity(s, inRepeat),
    description: s.zone,
    durationType: 'TIME',
    durationValue: Math.round(s.minutes * 60),
    // Garmin's pace targets are speeds in metres per second: low = the slow end.
    ...(pace
      ? { targetType: 'PACE', targetValueLow: 1000 / s.slowSecPerKm!, targetValueHigh: 1000 / s.fastSecPerKm! }
      : { targetType: 'OPEN' }),
  };
}

/** Garmin's V2 workout body for a checked session. */
export function toGarminWorkout(w: WorkoutInput) {
  let order = 0;
  const steps = w.steps.map((s) => {
    if ('repeat' in s) {
      const at = ++order;
      return {
        type: 'WorkoutRepeatStep',
        stepOrder: at,
        repeatType: 'REPEAT_UNTIL_STEPS_CMPLT',
        repeatValue: s.repeat,
        steps: s.steps.map((r) => garminStep(r, ++order, true)),
      };
    }
    return garminStep(s, ++order, false);
  });
  return {
    workoutName: w.name,
    description: w.description ?? 'From your Film My Run training plan',
    sport: 'RUNNING',
    workoutProvider: 'Film My Run',
    workoutSourceId: 'Film My Run',
    isSessionTransitionEnabled: false,
    segments: [{ segmentOrder: 1, sport: 'RUNNING', steps }],
  };
}

async function garmin(url: string, token: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers } });
  if (!res.ok) throw new Error(`Garmin ${init.method ?? 'GET'} ${new URL(url).pathname} ${res.status}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

/** Creates the workout and schedules it on `date`; returns Garmin's workout id. */
export async function sendWorkout(token: string, w: WorkoutInput): Promise<string> {
  if (w.replaceWorkoutId != null) {
    // Already gone (the runner deleted it in Garmin Connect) is fine.
    await garmin(`${WORKOUT_URL}/${encodeURIComponent(String(w.replaceWorkoutId))}`, token, { method: 'DELETE' }).catch(() => null);
  }
  const created = await garmin(WORKOUT_URL, token, { method: 'POST', body: JSON.stringify(toGarminWorkout(w)) });
  const workoutId = created?.workoutId;
  if (workoutId == null) throw new Error('Garmin returned no workout id');
  await garmin(SCHEDULE_URL, token, { method: 'POST', body: JSON.stringify({ workoutId, date: w.date }) });
  return String(workoutId);
}
