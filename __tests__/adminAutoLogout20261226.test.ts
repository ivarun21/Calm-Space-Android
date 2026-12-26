import { readFileSync } from 'fs';
import { join } from 'path';
import { createChunkedSecureStorage } from '@/lib/secureSessionStorage';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

// Varun, 26 Dec 2026: Admin khud logout ho gaya tha.
// Wajah: session chunks ek saath likhne par ghul sakte the, aur
// dheere session-restore par 2.5 second fallback login bhej deta tha.
describe('Admin auto logout fix', () => {
  it('ek saath do session write ghulte nahi, aakhri wala poora bachta hai', async () => {
    const data = new Map<string, string>();
    const store = {
      getItemAsync: async (key: string) => data.get(key) ?? null,
      setItemAsync: async (key: string, value: string) => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
        data.set(key, value);
      },
      deleteItemAsync: async (key: string) => { data.delete(key); },
    };
    const storage = createChunkedSecureStorage(store);
    const first = 'a'.repeat(5000);
    const second = 'b'.repeat(4200);
    await Promise.all([
      storage.setItem('sb-session', first),
      storage.setItem('sb-session', second),
    ]);
    await expect(storage.getItem('sb-session')).resolves.toBe(second);
  });

  it('khaali INITIAL_SESSION aur dheera restore login par nahi bhejta', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain("event === 'INITIAL_SESSION' && !nextSession");
    expect(auth).toContain('loadingFallback');
    expect(auth).not.toContain('setTimeout(() => {\n            if (mounted) setLoading(false);\n        }, 2500)');
  });
});
