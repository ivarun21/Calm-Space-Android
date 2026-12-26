import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('register entry order', () => {
  it('mood waits for PIN, details and loaded Home', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('pinClearUserId === userId');
    expect(layout).toContain('profileClearUserId === userId');
    expect(layout).toContain('setEntryGatesClear(userId, entryGatesClear)');
    const profileGate = read('components/ProfileDetailsGate.tsx');
    expect(profileGate).toContain("onClearChangeRef.current?.(active && mode === 'clear')");
    for (const path of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      const screen = read(path);
      expect(screen).toContain('homeReadyForMood');
      expect(screen).toContain('if (!homeReadyForMood)');
      expect(screen).toContain('}, 600);');
      expect(screen).toContain('areEntryGatesClear(session?.user.id)');
    }
  });
});
