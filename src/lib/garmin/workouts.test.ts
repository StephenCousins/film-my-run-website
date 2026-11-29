import { describe, expect, it } from 'vitest';
import { toGarminWorkout, workoutInput } from './workouts';

describe('Garmin workouts', () => {
  it('turns intervals into a warm-up, a repeat of work and recovery, the last rep and a cool-down', () => {
    const w = workoutInput.parse({
      date: '2026-12-01',
      name: 'Intervals: 5 × 3 min',
      steps: [
        { minutes: 15, zone: 'easy', fastSecPerKm: 330, slowSecPerKm: 365 },
        { repeat: 4, steps: [{ minutes: 3, zone: 'interval', fastSecPerKm: 240, slowSecPerKm: 255 }, { minutes: 2, zone: 'recovery', recovery: true }] },
        { minutes: 3, zone: 'interval', fastSecPerKm: 240, slowSecPerKm: 255 },
        { minutes: 10, zone: 'easy' },
      ],
    });
    const g = toGarminWorkout(w);
    const [warm, rep, last, cool] = g.segments[0].steps as Array<Record<string, unknown>>;
    expect(g.sport).toBe('RUNNING');
    expect(warm).toMatchObject({ stepOrder: 1, intensity: 'ACTIVE', durationType: 'TIME', durationValue: 900, targetType: 'PACE' });
    expect(warm.targetValueLow as number).toBeCloseTo(1000 / 365);
    expect(warm.targetValueHigh as number).toBeCloseTo(1000 / 330);
    expect(rep).toMatchObject({ type: 'WorkoutRepeatStep', stepOrder: 2, repeatValue: 4 });
    expect((rep.steps as Array<Record<string, unknown>>).map((s) => [s.stepOrder, s.intensity, s.targetType])).toEqual([
      [3, 'INTERVAL', 'PACE'],
      [4, 'RECOVERY', 'OPEN'],
    ]);
    expect(last).toMatchObject({ stepOrder: 5, intensity: 'ACTIVE' });
    expect(cool).toMatchObject({ stepOrder: 6, targetType: 'OPEN' });
  });

  it('refuses bodies the app would never send', () => {
    const ok = { date: '2026-12-01', name: 'Easy run', steps: [{ minutes: 40, zone: 'easy' }] };
    expect(workoutInput.safeParse(ok).success).toBe(true);
    expect(workoutInput.safeParse({ ...ok, date: '1 Dec' }).success).toBe(false);
    expect(workoutInput.safeParse({ ...ok, steps: [] }).success).toBe(false);
    expect(workoutInput.safeParse({ ...ok, steps: [{ minutes: 9999, zone: 'easy' }] }).success).toBe(false);
    expect(workoutInput.safeParse({ ...ok, steps: [{ minutes: 5, zone: 'swim' }] }).success).toBe(false);
    expect(workoutInput.safeParse({ ...ok, steps: [{ minutes: 5, zone: 'easy', fastSecPerKm: 5 }] }).success).toBe(false);
  });
});
