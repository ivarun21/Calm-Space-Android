import * as fs from 'fs';
import * as path from 'path';
import {
  applyChatPinPending,
  mergeChatPins,
  sanitizeChatPinPending,
} from '@/lib/chatPins';
import {
  contentReportKey,
  isAlreadyReportedError,
  isResolvedFallbackReport,
} from '@/lib/contentReportFallback';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Varun, 26 Dec 2026: DB wale 3 kaam ka client hissa.
// Pin server sync merge + offline pending + realtime, dobara
// report already-reported success (fallback nahi), resolved
// fallback rows Reports/badge mein double nahi.
describe('client db3 sync', () => {
  it('pin merge: server pehle, phone wala pin judta hai, limit pakki', () => {
    expect(mergeChatPins(['a'], ['b'], [])).toEqual(['a', 'b']);
    expect(mergeChatPins(['a', 'b', 'c'], ['d'], [])).toEqual(['a', 'b', 'c']);
    expect(mergeChatPins([], ['a', 'a', 'b'], [])).toEqual(['a', 'b']);
  });

  it('offline unpin merge mein wapas pin nahi hota', () => {
    const pending = [{ partnerId: 'a', action: 'unpin' as const }];
    expect(mergeChatPins(['a', 'b'], ['a', 'b'], pending)).toEqual(['b']);
    expect(applyChatPinPending(['b'], [
      { partnerId: 'c', action: 'pin' },
    ])).toEqual(['b', 'c']);
  });

  it('pending copy saaf hoti hai, aakhri badlav asal hai', () => {
    expect(sanitizeChatPinPending([
      { partnerId: 'a', action: 'pin' },
      { partnerId: 'a', action: 'unpin' },
      { partnerId: '', action: 'pin' },
      { partnerId: 'b', action: 'kuch-bhi' },
      'junk',
    ])).toEqual([{ partnerId: 'a', action: 'unpin' }]);
    expect(sanitizeChatPinPending(null)).toEqual([]);
  });

  it('pin hook server insert/delete, pending aur realtime use karta hai', () => {
    const hook = read('lib/useChatPins.ts');
    expect(hook).toContain("from('chat_pins')");
    expect(hook).toContain('.insert({ owner_id: owner, partner_id: partnerId })');
    expect(hook).toContain('chatPinPendingStorageKey');
    expect(hook).toContain('subscribeWithResubscribe');
    expect(hook).toContain("table: 'chat_pins'");
    expect(hook).toContain('Unpin one chat first');
  });

  it('dobara report already-reported hai, fallback nahi jaati', () => {
    expect(isAlreadyReportedError({ code: '23505' })).toBe(true);
    expect(isAlreadyReportedError(
      { message: 'duplicate key value violates unique constraint' })).toBe(true);
    expect(isAlreadyReportedError({ code: '42501' })).toBe(false);
    expect(isAlreadyReportedError(null)).toBe(false);
    const safety = read('lib/userSafety.ts');
    expect(safety).toContain('isAlreadyReportedError(error)) return true');
  });

  it('resolved fallback dobara nahi ginti, asal report ek hi row', () => {
    expect(isResolvedFallbackReport('resolved')).toBe(true);
    expect(isResolvedFallbackReport('open')).toBe(false);
    expect(isResolvedFallbackReport(null)).toBe(false);
    expect(contentReportKey('u1', 'post', 'p1')).toBe('u1|post|p1');
    const reports = read('components/admin/ContentReports.tsx');
    expect(reports).toContain('isResolvedFallbackReport(row.status)');
    expect(reports).toContain('contentReportKey');
    const badges = read('lib/useAdminBadges.ts');
    expect(badges).toContain("status.neq.resolved");
  });
});
