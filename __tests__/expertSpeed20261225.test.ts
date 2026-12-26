import { readFileSync } from 'fs';
import { join } from 'path';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
describe('expert speed 2026-12-25', () => {
  it('clients load pending and rest in parallel, single-flight', () => {
    const s = read('src/features/expert/screens/ExpertClientsScreen.tsx');
    expect(s).toContain('Promise.all([');
    expect(s).toContain('loadInFlightRef');
  });
  it('schedule shows cached date instantly', () => {
    const s = read('src/features/expert/screens/ExpertScheduleScreen.tsx');
    expect(s).toContain('allSchedulesRef.current.get');
  });
  it('query retry delay stays under 0.7s', () => {
    const s = read('src/providers/QueryProvider.tsx');
    expect(s).toContain('Math.min(250 * 2 ** attempt, 600)');
  });
});
