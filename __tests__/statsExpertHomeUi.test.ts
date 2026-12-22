import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('stats dabba notification bar se neeche, expert front student jaisa', () => {
  it('student stats safe area ke upar extra jagah leta hai', () => {
    const home = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(home).toContain('paddingTop: Math.max(HEADER_TOP_PADDING, insets.top + 28)');
  });

  it('expert stats bhi safe area ke neeche se shuru hota hai', () => {
    const tab = read('components/expert/ExpertMoodTab.tsx');
    expect(tab).toContain('useSafeAreaInsets');
    expect(tab).toContain('paddingTop: insets.top + 28');
  });

  it('expert front page student jaisa hai, function sab wahi', () => {
    const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(home).toContain('getGreeting()');
    expect(home).toContain('timeOfDayIcon()');
    expect(home).toContain('Your Space');
    expect(home).toContain('accessibilityLabel="Profile and settings"');
    expect(home).not.toContain('AnimatedBackground');
    // Expert ke kaam sab rahe: announcement, clients, chat, schedule, support, toolkit.
    expect(home).toContain('<NotificationSender onSend={handleSendNotification}');
    expect(home).toContain('label="My Clients"');
    expect(home).toContain('label="Consultations"');
    expect(home).toContain('label="Schedule"');
    expect(home).toContain('label="Support"');
    expect(home).toContain('label="Toolkit"');
  });
});
