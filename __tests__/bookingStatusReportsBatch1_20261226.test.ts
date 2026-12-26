/**
 * Batch 1 (26 Dec 2026): booking status ek, cancelled Peer ko
 * Pending nahi, report fallback Admin Reports mein dikhe.
 */
import * as fs from 'fs';
import * as path from 'path';

import {
  bookingStatusLabel,
  normalizeBookingStatus,
} from '@/lib/bookingStatus';
import {
  buildContentReportFallbackMessage,
  isContentReportFallbackMessage,
  parseContentReportFallbackMessage,
} from '@/lib/contentReportFallback';
import { normalizeAdminBooking } from '@/lib/adminOverview';
import { summarizeProviderSessions } from '@/lib/providerSummary';
import { planBookingRemoval, visibleSessionHistory } from '@/lib/bookingDelete';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const REPORTER = '11111111-1111-4111-8111-111111111111';
const REPORTED = '22222222-2222-4222-8222-222222222222';

describe('canonical booking status', () => {
  it('writer wala complete aur purani completed row ek hain', () => {
    expect(normalizeBookingStatus('complete')).toBe('complete');
    expect(normalizeBookingStatus('completed')).toBe('complete');
    expect(normalizeBookingStatus(' Completed ')).toBe('complete');
    expect(bookingStatusLabel('complete')).toBe('Completed');
    expect(bookingStatusLabel('completed')).toBe('Completed');
  });

  it('purane confirmed/declined/canceled alias padhne mein canonical', () => {
    expect(normalizeBookingStatus('confirmed')).toBe('approved');
    expect(normalizeBookingStatus('declined')).toBe('rejected');
    expect(normalizeBookingStatus('canceled')).toBe('cancelled');
    expect(normalizeBookingStatus('cancelled')).toBe('cancelled');
  });

  it('anjaan status pending nahi banta', () => {
    expect(normalizeBookingStatus('')).toBeNull();
    expect(normalizeBookingStatus(null)).toBeNull();
    expect(normalizeBookingStatus('whatever')).toBeNull();
    expect(bookingStatusLabel('whatever')).toBe('Status not available');
  });

  it('student history complete ko Completed dikhaye, dead alias case na ho', () => {
    const item = read('components/student/SessionHistoryItem.tsx');
    expect(item).toContain('normalizeBookingStatus(session.status)');
    expect(item).toContain("case 'complete': return { label: 'Completed'");
    expect(item).not.toContain("case 'completed'");
    expect(item).not.toContain("case 'confirmed'");
    expect(item).not.toContain("case 'declined'");
  });

  it('Peer cancelled ko pending nahi banata, Cancelled filter hai', () => {
    const peer = read('src/features/student/screens/PeerClientsScreen.tsx');
    expect(peer).toContain(
      "status: normalizeBookingStatus(session.status) ?? 'unknown'");
    expect(peer).not.toContain(
      "['pending', 'approved', 'rejected', 'complete'].includes");
    expect(peer).toContain("{ value: 'cancelled', label: 'Cancelled' }");
    expect(peer).toContain('bookingStatusLabel(client.status)');
  });

  it('Expert bhi cancelled/anjaan ko pending nahi banata', () => {
    const expert = read('src/features/expert/screens/ExpertClientsScreen.tsx');
    expect(expert).toContain(
      "status: normalizeBookingStatus(session.status) ?? 'unknown'");
    expect(expert).not.toContain("status: session.status || 'pending'");
    expect(expert).toContain("case 'cancelled': return '#6E6A85'");
  });

  it('admin overview purani completed row ko complete gine, anjaan unknown', () => {
    expect(normalizeAdminBooking({ id: '1', status: 'completed' }).status)
      .toBe('complete');
    expect(normalizeAdminBooking({ id: '2', status: 'confirmed' }).status)
      .toBe('approved');
    expect(normalizeAdminBooking({ id: '3' }).status).toBe('unknown');
    const old = normalizeAdminBooking({ id: '4', status: 'confirmed' });
    expect(old.rawStatus).toBe('confirmed');
  });

  it('provider summary aur booking delete alias samjhen', () => {
    const summary = summarizeProviderSessions(
      [{ status: 'confirmed', session_date: '2026-12-26' },
       { status: 'cancelled', session_date: '2026-12-26' }],
      '2026-12-26');
    expect(summary.approved).toBe(1);
    expect(summary.pending).toBe(0);
    expect(planBookingRemoval(
      { id: 'b', student_id: 's', status: 'confirmed' }, 's').freeSlot)
      .toBe(true);
    expect(visibleSessionHistory(
      [{ status: 'canceled' }, { status: 'complete' }])).toHaveLength(1);
  });

  it('koi writer alias status nahi likhta', () => {
    for (const file of [
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/expert/screens/ExpertClientsScreen.tsx',
      'components/admin/AdminOverview.tsx',
      'src/features/student/hooks/useSessionHistory.ts',
    ]) {
      const src = read(file);
      expect(src).not.toMatch(
        /status:\s*'(completed|confirmed|declined|canceled)'/);
    }
  });
});

describe('report fallback Admin Reports mein', () => {
  it('fallback message bane aur wapas parse ho', () => {
    const message = buildContentReportFallbackMessage({
      targetType: 'post',
      targetId: 'post-1',
      reportedUserId: REPORTED,
      reporterId: REPORTER,
      reason: 'Spam or scam',
    });
    expect(isContentReportFallbackMessage(message)).toBe(true);
    expect(parseContentReportFallbackMessage(message)).toEqual({
      targetType: 'post',
      targetId: 'post-1',
      reportedUserId: REPORTED,
      reporterId: REPORTER,
      reason: 'Spam or scam',
    });
    expect(parseContentReportFallbackMessage('normal help')).toBeNull();
    expect(isContentReportFallbackMessage('normal help')).toBe(false);
  });

  it('purana fallback format bhi parse ho, unknown user null', () => {
    const old = '[Content report] type=user target=' + REPORTED +
      ' reported_user=unknown reporter=' + REPORTER + ' reason=Other';
    expect(parseContentReportFallbackMessage(old)?.reportedUserId).toBeNull();
    expect(parseContentReportFallbackMessage(old)?.reporterId).toBe(REPORTER);
  });

  it('ContentReports fallback rows merge kare, Help unhe chhupaye', () => {
    const reports = read('components/admin/ContentReports.tsx');
    expect(reports).toContain('fetchFallbackReports');
    expect(reports).toContain("source: 'help-fallback'");
    expect(reports).toContain('Saved through Help fallback');
    const help = read('components/admin/AdminHelpMessages.tsx');
    expect(help).toContain('isContentReportFallbackMessage(row.message)');
  });

  it('badge fallback ko Reports mein gine, Help mein nahi, bottom par dikhe', () => {
    const badges = read('lib/useAdminBadges.ts');
    expect(badges).toContain(
      "q.not('message', 'ilike', CONTENT_REPORT_FALLBACK_PATTERN)");
    expect(badges).toContain(
      "q.ilike('message', CONTENT_REPORT_FALLBACK_PATTERN)");
    expect(read('components/PanelTabBar.tsx'))
      .toContain('badge: helpCount + reportCount');
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx'))
      .toContain('badge: helpCount + reportCount');
  });

  it('submitReport fallback ek hi builder se bane', () => {
    const safety = read('lib/userSafety.ts');
    expect(safety).toContain('buildContentReportFallbackMessage({');
    expect(safety).not.toContain('`[Content report] type=');
  });
});
