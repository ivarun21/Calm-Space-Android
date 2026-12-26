import * as fs from 'fs';
import * as path from 'path';
import { promptableMoodSlot } from '@/lib/moodSafety';

// UI misc batch: mandala surrounding UI, journal background/gratitude,
// smaller shared BackButton, home motivation line, one-tap mood popup
// with the one-hour skip, and scrollable select/picker popups.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('mandala surrounding UI (artwork untouched)', () => {
  const src = read('src/features/toolkit/screens/mandala-editor.tsx');

  it('keeps the exact palette, paths rendering and colouring logic', () => {
    for (const hex of ['#000000', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF',
      '#00FFFF', '#FFA500', '#800080', '#FFC0CB', '#A52A2A', '#808080', '#FF6B6B',
      '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD']) {
      expect(src).toContain(`"${hex}"`);
    }
    expect(src).toContain('viewBox="5 5 500 500"');
    // Memoised path: tap handler is stable, only tapped path re-renders.
    expect(src).toContain('const MandalaPath = memo(');
    expect(src).toContain('onPressIn={() => onPress(id)}');
    expect(src).toContain('onPress={handlePress}');
    expect(src).toContain('defaultFill={p.defaultFill}');
    expect(src).toContain('fill={fill}');
    expect(src).toContain('strokeWidth={template.strokeWidth}');
  });

  it('has a themed header, cards, colour tray and responsive canvas', () => {
    // Design top bar: X close left, custom colour + check save right,
    // no duplicate back button or centred title.
    expect(src).toContain('accessibilityLabel="Close mandala colouring"');
    expect(src).toContain('accessibilityLabel="Custom colour"');
    expect(src).toContain('accessibilityLabel="Share image"');
    expect(src).not.toContain('<BackButton />');
    expect(src).toContain('Colors.sunGlowSoft');
    expect(src).toContain('Colors.buttonPrimary');
    expect(src).toContain('useWindowDimensions');
    expect(src).toContain('canvasArea.width - 12'); // measured card ka sabse bada square
    expect(src).toContain('windowWidth - 28'); // pehle frame ka near-full-width fallback
    expect(src).not.toContain('width: 400');
    // No plain system buttons left.
    expect(src).not.toContain('<Button');
  });
});

describe('journal background + gratitude history', () => {
  const src = read('src/features/student/screens/JournalScreen.tsx');

  it('theme buttons share the row evenly inside a capped scroll popup', () => {
    expect(src).toContain("flexDirection: 'row', gap: 10");
    expect(src).toContain("maxHeight: '88%'");
    expect(src).toContain('Deep Lavender');
    // Both theme buttons flex inside the box instead of overflowing it.
    expect(src.match(/flex: 1,\s*\n\s*minWidth: 0,\s*\n\s*minHeight: 52/g)?.length).toBe(2);
  });

  it('saved gratitude entries show on the journal screen and in the modal', () => {
    expect(src).toContain('Saved Gratitude Entries');
    expect(src).toContain('Saved Entries');
    expect(src).not.toContain('gratitudeEntries.slice(0, 7)');
    // Saving no longer auto-closes the modal before history is seen.
    expect(src).not.toContain('setGratitudeModal(false);\n      }, 1200)');
  });

  it('toolkit gratitude shows the full history, newest first', () => {
    const toolkit = read('src/features/toolkit/screens/three-minute-gratitude.tsx');
    expect(toolkit).not.toContain('gratitudeEntries.slice(0, 5)');
    expect(toolkit).toContain('b.date.localeCompare(a.date)');
  });
});

describe('shared BackButton is smaller with a comfortable tap area', () => {
  const src = read('components/BackButton.tsx');
  it('small visual pill, large hitSlop', () => {
    expect(src).toContain('minHeight: 36');
    expect(src).toContain('paddingVertical: 5');
    expect(src).toContain('size={17}');
    expect(src).toContain('hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}');
  });
});

describe('home motivation line wraps instead of cutting', () => {
  const src = read('src/features/student/screens/StudentHomeScreen.tsx');
  it('new home design greeting wraps instead of cutting', () => {
    expect(src).toContain('Take a gentle breath and check in with yourself.');
    expect(src).toContain('Daily Check-in');
    expect(src).toContain('>{getGreeting');
  });
});

describe('mood popup: one tap saves and closes; >1h missed is skipped', () => {
  const src = read('components/student/MoodCheckInModal.tsx');
  it('has no Done step; a successful tap closes the popup', () => {
    expect(src).not.toContain('>Done</Text>');
    expect(src).toContain('resetAndClose();');
    expect(src).toContain('Tap a mood — it saves and closes by itself.');
  });

  it('slot ke beech kabhi bhi mood poochha jata hai, sirf chhe slot', () => {
    expect(promptableMoodSlot(new Date(2026, 11, 14, 14, 59), new Set())?.scheduleKey).toBe('slot_3');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 20, 30), new Set())?.scheduleKey).toBe('slot_6');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 20, 30), new Set(['slot_6']))).toBeNull();
    expect(promptableMoodSlot(new Date(2026, 11, 14, 21, 0), new Set())).toBeNull();
  });

  it('notification tap only opens the popup when a prompt is due', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      expect(read(rel)).toContain('if (await checkForMoodPrompt()) setMoodModalVisible(true);');
    }
  });
});

describe('select/picker popups scroll with capped height', () => {
  const cases: [string, string][] = [
    ['components/AppAlertHost.tsx', "maxHeight: '88%'"],
    ['components/PostMenuSheet.tsx', "maxHeight: '88%'"],
    ['components/student/MoodCalendar.tsx', "maxHeight: '88%'"],
    ['components/chat/ProfileBioSheet.tsx', "maxHeight: '88%'"],
    ['components/settings/DeleteAccountGate.tsx', "maxHeight: '90%'"],
    ['src/features/student/screens/ChatScreen.tsx', "maxHeight: '88%'"],
    ['src/features/toolkit/screens/toolkit-grounding.tsx', 'flexShrink: 1'],
    ['src/features/toolkit/screens/toolkit-movement.tsx', "maxHeight: '92%'"],
    ['src/features/toolkit/screens/toolkit-focus.tsx', "maxHeight: '92%'"],
  ];
  it.each(cases)('%s has ScrollView + capped height', (rel, needle) => {
    const src = read(rel);
    expect(src).toContain('ScrollView');
    expect(src).toContain(needle);
  });

  it('already-scrollable select popups stay scrollable', () => {
    for (const rel of [
      'components/admin/modals/UserTypeModal.tsx',
      'components/modals/ReportReasonHost.tsx',
      'src/components/ColorPicker.tsx',
      'components/student/ToolkitModal.tsx',
      'components/student/modals/BookingModal.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('ScrollView');
      // Capped by maxHeight, or a fixed sheet height (BookingModal 85%).
      expect(src).toMatch(/maxHeight|height: '\d+%'/);
    }
  });
});

describe('community expert badge + logout button (Varun, 22 Dec)', () => {
  it('expert post par badge, student post par kuch nahi', () => {
    const src = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(src).toContain('function ExpertBadge');
    expect(src).toContain("!== 'EXPERT') return null");
    expect(src).toContain('<ExpertBadge authorType={item.author_type} />');
    // Naam ab bhi nahi dikhta, community anonymous hi hai
    // Naam shared mapping (lib/communityFeed) anonymous par khaali karta hai.
    expect(src).toContain('mapCommunityFeedRow(row, true)');
    expect(read('lib/communityFeed.ts')).toContain("author_name: '', author_username: ''");
  });

  it('logout har panel me Admin jaisa button hai, sirf text nahi', () => {
    for (const rel of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('styles.logoutButton');
      expect(src).toContain('log-out-outline');
      expect(src).toContain('Log out of your account');
      expect(src).not.toContain('logoutTextBtn');
    }
  });
});

describe('preferences notification button + blocked users (Varun, 22 Dec)', () => {
  it('student settings me Notifications/Preferences button nahi hai', () => {
    const src = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(src).not.toContain("row('notifications-outline', 'Notifications'");
    expect(src).not.toContain('PREFERENCES');
    // Export my data ka function Privacy me bacha hai
    expect(src).toContain("'Export my data'");
  });

  it('blocked users main settings par Logout ke theek upar hai, har panel me', () => {
    for (const rel of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('<BlockedUsersSection');
      // Admin me Change Password bhi wahi button style hai, isliye aakhri wala Logout hai
      expect(src.indexOf('<BlockedUsersSection')).toBeLessThan(src.lastIndexOf('styles.logoutButton'));
    }
    // Purani jagah (Preferences section) se hat gaya
    const section = read('components/settings/AccountSettingsSection.tsx');
    expect(section).not.toContain('>Blocked users</Text>');
    const box = read('components/settings/BlockedUsersSection.tsx');
    expect(box).toContain('Blocked Users');
    expect(box).toContain('Unblock');
  });
});

describe('messages long-press select + three dots + pin (Varun, 22 Dec)', () => {
  it('student/admin inbox: koi button nahi, long press se Select All/Delete All, pin, chat wale features', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).not.toContain('Hide Chats');
    // Select/Delete button pehle se nahi dikhta, long press se select shuru
    expect(src).toContain('onLongPress={() => startSelecting(item.sender_id)}');
    expect(src).toContain('>Select All</Text>');
    expect(src).toContain("'Delete All'");
    expect(src).toContain('ellipsis-vertical');
    // Three dots me Pin + chat ke andar wale features bilkul waise hi
    expect(src).toContain("label: pinnedIds.includes(menuTarget.sender_id) ? 'Unpin chat' : 'Pin chat'");
    expect(src).toContain("label: 'Change Name'");
    expect(src).toContain("label: 'Clear Chat'");
    expect(src).toContain("label: 'Report User'");
    expect(src).toContain("'Unblock User' : 'Block User'");
    // Pin ki hui chat upar
    expect(src).toContain('pinnedFirst');
    // Pin limit andar hi hai (shared hook), screen par number nahi
    expect(src).toContain('useChatPins(signedInUserId)');
    expect(read('lib/chatPins.ts')).toContain('MAX_CHAT_PINS = 3');
    expect(read('lib/useChatPins.ts')).toContain('Unpin one chat first');
    // Delete se pehle pakka poochha jata hai
    expect(src).toContain("'Delete All Chats'");
  });

  it('expert consultations me bhi wahi long-press select, pin aur three dots hai', () => {
    const src = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(src).not.toContain('Hide Conversation');
    expect(src).toContain('onLongPress={() => startSelecting(item.sender_id)}');
    expect(src).toContain('>Select All</Text>');
    expect(src).toContain("'Delete All'");
    expect(src).toContain('ellipsis-vertical');
    expect(src).toContain("label: pinnedIds.includes(menuTarget.sender_id) ? 'Unpin chat' : 'Pin chat'");
    expect(src).toContain("label: 'Change Name'");
    expect(src).toContain("label: 'Clear Chat'");
    expect(src).toContain("label: 'Report User'");
    expect(src).toContain("'Unblock User' : 'Block User'");
    expect(src).toContain('pinnedFirst');
    expect(src).toContain('useChatPins(session?.user.id ?? null)');
    expect(read('lib/chatPins.ts')).toContain('MAX_CHAT_PINS = 3');
    expect(read('lib/useChatPins.ts')).toContain('Unpin one chat first');
  });
});
