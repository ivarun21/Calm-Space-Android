import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('profile page turant khule', () => {
  it('Student Settings profile query par spinner gate nahi lagata', () => {
    const screen = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(screen).not.toContain('if (isLoading)');
    expect(screen).not.toContain('<LinearGradient key={view}');
  });

  it('useProfile cache se turant data deta hai', () => {
    expect(read('api/Profile.ts')).toContain('staleTime: 5 * 60 * 1000');
  });
});
