import { sanitizeDeepLinkPath } from '@/lib/deepLinkSafety';

describe('sanitizeDeepLinkPath', () => {
  it('allows known routes', () => {
    expect(sanitizeDeepLinkPath('/student/student-home')).toBe('/student/student-home');
    expect(sanitizeDeepLinkPath('/help')).toBe('/help');
    expect(sanitizeDeepLinkPath('/')).toBe('/');
  });

  it('handles full scheme URLs', () => {
    expect(sanitizeDeepLinkPath('calmspace://student/student-home')).toBe(
      '/student/student-home',
    );
  });

  it('rejects unknown routes to home', () => {
    expect(sanitizeDeepLinkPath('/wp-admin')).toBe('/');
    expect(sanitizeDeepLinkPath('calmspace://evil/phish')).toBe('/');
    expect(sanitizeDeepLinkPath('')).toBe('/');
  });

  it('rejects traversal and encoded segments', () => {
    expect(sanitizeDeepLinkPath('/student/../admin')).toBe('/');
    expect(sanitizeDeepLinkPath('/student/%2e%2e/admin')).toBe('/');
  });

  it('keeps only allowlisted params with valid shapes', () => {
    expect(
      sanitizeDeepLinkPath('/reset-password?type=recovery&access_token=secret'),
    ).toBe('/reset-password?type=recovery');
    expect(
      sanitizeDeepLinkPath('/student/student-home?registration=241302262&redirect=https://evil.example'),
    ).toBe('/student/student-home?registration=241302262');
    expect(sanitizeDeepLinkPath('/reset-password?type=admin')).toBe('/reset-password');
  });
});
