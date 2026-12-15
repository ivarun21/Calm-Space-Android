import {
  deletionFailureMessage,
  isDeletionServiceMissing,
  reauthFailureMessage,
} from '@/lib/accountDeletion';

describe('account deletion errors', () => {
  it('detects a missing deletion service', () => {
    expect(isDeletionServiceMissing(404, null)).toBe(true);
    expect(isDeletionServiceMissing(null, 'PGRST202')).toBe(true);
    expect(isDeletionServiceMissing(500, null)).toBe(false);
    expect(isDeletionServiceMissing(null, null)).toBe(false);
  });
  it('words each failure plainly', () => {
    expect(deletionFailureMessage('service-unavailable')).toContain('not available');
    expect(deletionFailureMessage('network')).toContain('connection');
    expect(deletionFailureMessage('unknown')).toContain('try again');
  });
  it('separates wrong password from other re-auth failures', () => {
    expect(reauthFailureMessage('invalid_credentials')).toContain('does not match');
    expect(reauthFailureMessage('over_request_rate_limit')).toContain('wait');
    expect(reauthFailureMessage(undefined)).toContain('could not verify');
  });
});
