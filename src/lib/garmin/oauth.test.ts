import { describe, expect, it } from 'vitest';
import { authorizeUrl, deregisteredIds, permissionChanges, pkceChallenge, pkceVerifier, pushedActivities, readState, signState } from './oauth';

const secret = 'test-secret';

describe('Garmin OAuth state', () => {
  it('round-trips the member id', () => {
    expect(readState(signState(42, secret, 0), secret, 1000)).toBe(42);
  });
  it('rejects an expired state', () => {
    expect(readState(signState(42, secret, 0), secret, 16 * 60_000)).toBeNull();
  });
  it('rejects a tampered or foreign state', () => {
    const s = signState(42, secret, 0);
    const forged = Buffer.from(JSON.stringify({ u: 1, e: 9e15, n: 'x' })).toString('base64url') + '.' + s.split('.')[1];
    expect(readState(forged, secret, 0)).toBeNull();
    expect(readState(s, 'other-secret', 0)).toBeNull();
    expect(readState('junk', secret, 0)).toBeNull();
  });
});

describe('PKCE', () => {
  it('derives a valid, secret-bound verifier', () => {
    const v = pkceVerifier('state', secret);
    expect(v).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(pkceVerifier('state', 'other')).not.toBe(v);
  });
  it('puts the S256 challenge of the callback-rebuilt verifier in the link', () => {
    const url = new URL(authorizeUrl({ clientId: 'cid', clientSecret: secret }, 7, 0));
    const state = url.searchParams.get('state')!;
    expect(readState(state, secret, 0)).toBe(7);
    expect(url.searchParams.get('code_challenge')).toBe(pkceChallenge(pkceVerifier(state, secret)));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('client_id')).toBe('cid');
  });
});

describe('webhook bodies', () => {
  it('reads deregistrations', () => {
    expect(deregisteredIds({ deregistrations: [{ userId: 'a' }, { userId: '' }, {}] })).toEqual(['a']);
    expect(deregisteredIds(null)).toEqual([]);
  });
  it('reads permission changes', () => {
    expect(permissionChanges({ userPermissionsChange: [{ userId: 'a', permissions: ['ACTIVITY_EXPORT'] }, { userId: 'b' }] }))
      .toEqual([{ userId: 'a', permissions: ['ACTIVITY_EXPORT'] }]);
  });
});

describe('pushed activities', () => {
  it('keeps runs and walks with only the fields tick-off needs', () => {
    const acts = pushedActivities({
      activities: [
        { userId: 'g1', summaryId: 's1', activityType: 'TRAIL_RUNNING', startTimeInSeconds: 1_764_400_000, durationInSeconds: 3600.4, distanceInMeters: 10000, averageHeartRateInBeatsPerMinute: 150 },
        { userId: 'g1', summaryId: 's2', activityType: 'HIKING', startTimeInSeconds: 1_764_400_000, durationInSeconds: 600 },
        { userId: 'g1', summaryId: 's3', activityType: 'CYCLING', startTimeInSeconds: 1_764_400_000, durationInSeconds: 600 },
        { userId: 'g1', summaryId: 's4', activityType: 'RUNNING', durationInSeconds: 600 },
      ],
    });
    expect(acts).toEqual([
      { userId: 'g1', summaryId: 's1', activityType: 'TRAIL_RUNNING', startAt: new Date(1_764_400_000_000), durationS: 3600, distanceM: 10000 },
      { userId: 'g1', summaryId: 's2', activityType: 'HIKING', startAt: new Date(1_764_400_000_000), durationS: 600, distanceM: null },
    ]);
    expect(pushedActivities({ deregistrations: [] })).toEqual([]);
  });
});
