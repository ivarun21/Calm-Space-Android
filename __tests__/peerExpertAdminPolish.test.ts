// 16 Dec 2026 peer audit + expert/admin UI safai (code-side checks).
import { readFileSync } from 'fs';
import { join } from 'path';
import { audiencesForProfile, visibleAnnouncements } from '@/lib/announcements';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('peer panel audit', () => {
  const clients = read('src/features/student/screens/PeerClientsScreen.tsx');

  it('peer ko client ka email/phone kabhi nahi milta', () => {
    expect(clients).not.toContain('student_email');
    expect(clients).not.toContain('studentEmail');
    expect(clients).not.toContain('studentPhone');
  });

  it('approve/reject/complete sirf apni booking par, dusre peer ki nahi', () => {
    // Legacy request ID ya registration, dono mein se kisi ek se
    // judi ho sakti hai; ownerFilter dono ko apne profile se baandhta hai.
    expect(clients).toContain('expert_id.eq.${profile.id}');
    expect(clients).toContain('expert_registration_number.eq.${profile.registration_number}');
    const scoped = clients.match(/\.or\(ownerFilter\)/g) ?? [];
    // List + approve/reject/complete ke reads aur writes, sab scoped.
    expect(scoped.length).toBeGreaterThanOrEqual(7);
    // Slot taraf bhi wahi bandish (slot fetch + booked slot free karna).
    expect(clients).toContain('peer_id.eq.${profile.id}');
    expect(clients).toContain('peer_registration_number.eq.${profile.registration_number}');
    expect((clients.match(/\.or\(slotOwnerFilter\)/g) ?? []).length)
      .toBeGreaterThanOrEqual(2);
  });

  it('background refresh silent hai: spinner flicker / alert spam nahi', () => {
    expect(clients).toContain('silent = hasLoadedRef.current');
    expect(clients).toContain('profileRegRef');
  });

  it('khud se chat nahi, participant type asli wala', () => {
    expect(clients).toContain('You cannot chat with yourself.');
    expect(clients).toContain("participantType: client.studentType || 'STUDENT'");
  });

  it('community student/peer ke liye data mein bhi anonymous hai', () => {
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).not.toContain('profiles(name, username');
    expect(buddy).not.toContain('author?.name');
    // Mapping ab shared lib/communityFeed mein hai, anonymous=true ke saath.
    expect(buddy).toContain('mapLegacyCommunityPost(p, true)');
    expect(buddy).toContain('mapCommunityFeedRow(row, true)');
    expect(read('lib/communityFeed.ts')).toContain("author_name: ''");
    expect(buddy).not.toContain('{item.author_name}');
  });

  it('peer announcements: STUDENTS + PEERS + ALL, EXPERTS nahi', () => {
    expect(audiencesForProfile('PEER')).toEqual(['ALL', 'STUDENTS', 'PEERS']);
    const rows = (['ALL', 'STUDENTS', 'PEERS', 'EXPERTS'] as const).map(
      (receiver_type, i) => ({
        id: String(i), sender_id: 'e1', sender_name: 'Expert',
        sender_type: 'EXPERT' as const, receiver_type,
        title: 'Notice', message: 'Hello', priority: 'MEDIUM' as const,
        is_read: false, created_at: `2026-12-16T00:00:0${i}Z`,
      }),
    );
    const visible = visibleAnnouncements(rows, 'PEER').map(r => r.receiver_type);
    expect(visible).toContain('STUDENTS');
    expect(visible).toContain('PEERS');
    expect(visible).toContain('ALL');
    expect(visible).not.toContain('EXPERTS');
  });

  it('settings mein role switcher nahi hai', () => {
    const settings = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(settings.toLowerCase()).not.toContain('switch role');
    expect(settings).not.toContain("update({ type:");
    const expertSettings = read('src/features/expert/screens/ExpertSettingsScreen.tsx');
    expect(expertSettings.toLowerCase()).not.toContain('switch role');
  });

  it('khud ko book nahi kar sakte (peer apna slot)', () => {
    const booking = read('src/features/student/hooks/useStudentBooking.ts');
    expect(booking).toContain('You cannot book a session with yourself.');
  });

  it('schedule delete sirf apna slot, stale load guard ke saath', () => {
    const schedule = read('src/features/student/screens/PeerScheduleScreen.tsx');
    // Delete (single + delete-all) sirf apna slot: ownerFilter ID ya
    // registration se, aur booked slot kabhi delete nahi hota.
    expect(schedule).toContain('peer_id.eq.${profile.id}');
    expect(schedule).toContain('peer_registration_number.eq.${profile.registration_number}');
    expect(schedule).toContain(
      ".eq('id', slotId)\n                .or(ownerFilter)\n                .not('is_booked', 'is', true)\n                .is('booked_by', null)",
    );
    expect(schedule).toContain(
      ".or(ownerFilter)\n                .eq('date', dateString)\n                .not('is_booked', 'is', true)\n                .is('booked_by', null)",
    );
    expect(schedule).toContain('scheduleLoadSeq');
    expect(schedule).toContain('slotLoadSeq');
  });
});

describe('expert/admin UI safai (bright lavender, no kaala/grey)', () => {
  const darkOrGrey = /#111|#222|#333|#444|#555|#666|#888|#999/;
  const files = [
    'src/features/expert/screens/ExpertHomeScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
    'src/features/expert/screens/ExpertClientsScreen.tsx',
    'src/features/expert/screens/ExpertScheduleScreen.tsx',
    'src/features/expert/screens/ExpertChatScreen.tsx',
    'components/expert/ExpertCommunityTab.tsx',
    'components/admin/modals/PostModal.tsx',
    'components/admin/modals/CommentsModal.tsx',
    'components/admin/AdminStatsRow.tsx',
    'components/admin/AdminUserCard.tsx',
    'src/features/admin/screens/AdminHomeScreen.tsx',
    'src/features/admin/screens/AdminSettingsScreen.tsx',
    'src/features/admin/screens/AdminLocationScreen.tsx',
  ];
  it.each(files)('%s mein kaala/grey rang nahi', (file) => {
    expect(read(file)).not.toMatch(darkOrGrey);
  });

  it('expert home student panel jaise icon circles use karta hai, emoji nahi', () => {
    const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(home).toContain('icon="people"');
    expect(home).toContain('icon="chatbubbles"');
    expect(home).not.toContain('👥');
    expect(home).not.toContain('💬');
  });

  it('consultations student Messages jaisa dikhta hai', () => {
    const screen = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(screen).not.toContain('active conversation');
    expect(screen).toContain('Private chats');
    expect(screen).toContain('ChatAvatar');
    expect(screen).not.toContain('👨‍🎓');
  });
});
