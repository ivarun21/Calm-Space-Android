/**
 * Closed-app push events jo gayab the (26 Dec 2026): Help -> Admin,
 * SOS -> Admin (location kabhi nahi), nayi report -> Admin, report
 * karwai -> reporter, naya user -> Admin. Announcement audience
 * mein Admin hamesha. Booking recipient table ke hisaab se.
 * Pattern wahi purana: sirf row id, server actor/row/age verify,
 * fixed private text, dedupe.
 */
import * as fs from 'fs';
import * as path from 'path';

import { isSupportedEventPushRequest } from '@/lib/pushRequestSafety';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

const server = read('supabase/functions/send-push/index.ts');

describe('event push types', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('accepts every event type with only a row id', () => {
    for (const type of [
      'announcement', 'booking', 'community_post',
      'help_request', 'sos', 'report', 'report_update', 'new_user',
    ]) {
      expect(isSupportedEventPushRequest({ type, id })).toBe(true);
    }
    expect(isSupportedEventPushRequest({ type: 'sos', id: 'x' })).toBe(false);
    expect(isSupportedEventPushRequest({ type: 'broadcast', id })).toBe(false);
  });
});

describe('send-push server verification', () => {
  it('announcement audience mein Admin hamesha, expert wali students ko nahi', () => {
    expect(server).toContain("STUDENTS: ['STUDENT', 'PEER', 'ADMIN']");
    expect(server).toContain("PEERS: ['PEER', 'ADMIN']");
    expect(server).toContain("EXPERTS: ['EXPERT', 'ADMIN']");
    expect(server).not.toContain("EXPERTS: ['EXPERT', 'STUDENT']");
  });

  it('help/SOS/report/new user sirf Admin ko, actor + age verify ke saath', () => {
    expect(server).toContain("event.type === 'help_request'");
    expect(server).toContain("from('help')");
    expect(server).toContain('row.sender_id !== auth.user.id');
    expect(server).toContain("event.type === 'sos'");
    expect(server).toContain("from('student_locations')");
    expect(server).toContain("event.type === 'report'");
    expect(server).toContain("from('content_reports')");
    expect(server).toContain('row.reporter_id === auth.user.id');
    expect(server).toContain("event.type === 'new_user'");
    expect(server).toContain('eventId !== auth.user.id');
    expect(server).toContain('getUserById(eventId)');
    expect(server).toContain(".eq('type', 'ADMIN')");
    expect(server).toContain('fresh(row.created_at)');
    expect(server).toContain('fresh(row.shared_at)');
  });

  it('SOS notification mein location kabhi nahi: column select hi nahi hote', () => {
    const sosBranch = server.slice(
      server.indexOf("event.type === 'sos'"),
      server.indexOf("event.type === 'report'"),
    );
    expect(sosBranch).toContain(
      ".select('student_reg, is_emergency, status, shared_at')",
    );
    const selects = sosBranch.match(/\.select\('[^']*'\)/g) ?? [];
    for (const select of selects) {
      expect(select).not.toContain('latitude');
      expect(select).not.toContain('longitude');
      expect(select).not.toContain('address');
      expect(select).not.toContain('student_name');
    }
    expect(sosBranch).toContain("title = 'SOS alert'");
  });

  it('report karwai sirf Admin actor se reporter ko jaati hai', () => {
    expect(server).toContain("event.type === 'report_update'");
    expect(server).toContain("String(actor.type) !== 'ADMIN'");
    expect(server).toContain(
      ".select('reporter_id, status, updated_at')",
    );
    expect(server).toContain('fresh(row.updated_at)');
    expect(server).toContain('recipientIds = row.reporter_id === auth.user.id ? [] : [row.reporter_id]');
  });

  it('booking recipient table ke hisaab se: book/cancel Peer-Expert, approve/reject Student', () => {
    // Book (pending): student actor -> expert_id
    expect(server).toContain("status === 'pending'");
    expect(server).toContain('if (!actorIsStudent)');
    // Approve/reject/complete: expert actor -> student_id
    expect(server).toContain("status === 'approved' || status === 'rejected'");
    expect(server).toContain('if (!actorIsExpert)');
    expect(server).toContain("title = status === 'approved' ? 'Session approved'");
    expect(server).toContain(": 'Session completed'");
    // Cancel: student ya Admin actor -> expert_id (Peer/Expert)
    expect(server).toContain("status === 'cancelled' || status === 'canceled'");
    const cancelBranch = server.slice(
      server.indexOf("status === 'cancelled'"),
      server.indexOf("body = 'Open Calm Space to see your session'"),
    );
    expect(cancelBranch).toContain('recipientIds = [row.expert_id]');
    expect(cancelBranch).toContain("String(actor.type) !== 'ADMIN'");
    // Purana "dusra wala" recipient niyam gaya.
    expect(server).not.toContain(
      'row.student_id === auth.user.id ? row.expert_id : row.student_id',
    );
  });

  it('dedupe ek row + ek title par ek hi push', () => {
    expect(server).toContain(
      'firstPushForMessage(`${event.type}:${eventId}:${title}`)',
    );
  });
});

describe('client calls insert/update ke baad', () => {
  it('help, SOS, report, report karwai, naya user, admin cancel', () => {
    expect(read('src/features/public/screens/HelpScreen.tsx'))
      .toContain("requestEventPush('help_request', helpId)");
    expect(read('lib/emergencyLocationSharing.ts'))
      .toContain("requestEventPush('sos', saved!.id)");
    expect(read('lib/userSafety.ts'))
      .toContain("requestEventPush('report', rowId)");
    expect(read('components/admin/ContentReports.tsx'))
      .toContain("requestEventPush('report_update', row.id)");
    expect(read('src/features/auth/screens/StudentRegisterScreen.tsx'))
      .toContain("requestEventPush('new_user', userId)");
    expect(read('lib/ensureProfile.ts'))
      .toContain("requestEventPush('new_user', userId)");
    expect(read('components/admin/AdminOverview.tsx'))
      .toContain("requestEventPush('booking', booking.id)");
    expect(read('src/features/student/hooks/useSessionHistory.ts'))
      .toContain('if (cancelledFallback) void requestEventPush');
  });

  it('admin/sos channel phone par bante hain', () => {
    // Bina-badge channel naye _v2 id par hain (29 Dec 2026):
    // purane channel ka showBadge phone par code se nahi badalta.
    const channels = read('lib/badgeTypes.ts');
    expect(channels).toContain("{ id: 'admin_v2', name: 'Admin alerts', showBadge: false }");
    expect(channels).toContain("{ id: 'sos_v2', name: 'SOS alerts', showBadge: false }");
    const service = read('lib/notificationService.ts');
    expect(service).toContain('NOTIFICATION_CHANNELS');
    expect(service).toContain('showBadge: channel.showBadge');
  });

  it('report karwai ki umar ke liye updated_at migration taiyaar hai', () => {
    const migration = read(
      'supabase/migrations/20261226_content_reports_updated_at.sql',
    );
    expect(migration).toContain('alter table public.content_reports');
    expect(migration).toContain('add column if not exists updated_at');
    expect(migration).toContain('before update on public.content_reports');
  });
});

