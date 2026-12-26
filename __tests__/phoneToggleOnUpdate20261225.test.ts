import * as fs from 'fs';
import * as path from 'path';

const fn = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/functions/ota-manifest/index.ts'),
  'utf8',
);

describe('toggle ON wale phone ko update mile', () => {
  it('server check env key na mile tab bhi chale', () => {
    expect(fn).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(fn).toContain('jkkpeutduevzuelhlxnk.supabase.co');
    expect(fn).not.toContain('if (!supabaseUrl || !anonKey) return false');
  });
});
