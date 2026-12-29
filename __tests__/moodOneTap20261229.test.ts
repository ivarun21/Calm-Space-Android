/**
 * Mood one-tap save guard (Varun, 29 Dec 2026): sab panel me mood
 * pehle click par save ho, dusra click na lage.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('mood saves on the first tap', () => {
  const hook = read('src/features/mood/hooks/useMoodTracking.ts');

  it('does not block the first tap on a network identity check', () => {
    expect(hook).not.toContain('supabase.auth.getUser()');
    expect(hook).toContain('supabase.auth.getSession()');
  });

  it('waits for an earlier save instead of dropping the tap', () => {
    expect(hook).toContain('while (!saveGate.current.enter())');
    expect(hook).not.toContain('if (!saveGate.current.enter()) return false;');
  });

  it('queues instead of failing when the insert times out', () => {
    expect(hook).toContain('saveError = insertError;');
    expect(hook).toContain('updateExistingSlotEntry().catch(() => false)');
  });

  it('does not hold the popup behind the cache refresh', () => {
    expect(hook).not.toContain(
      "await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });\n      } catch {",
    );
    expect(hook).toContain(
      "void queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] })",
    );
  });
});
