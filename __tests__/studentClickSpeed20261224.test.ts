import { readFileSync } from 'fs';
import { join } from 'path';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
describe('student click speed', () => {
  it('Change Password profile query par spinner gate nahi lagata', () => {
    expect(read('src/features/student/screens/StudentChangePasswordScreen.tsx')).not.toContain('if (isLoading)');
  });
  it('cache 60 second fresh rehta hai, screen turant khulti hai', () => {
    expect(read('src/providers/QueryProvider.tsx')).toContain('staleTime: 60_000');
  });
});
