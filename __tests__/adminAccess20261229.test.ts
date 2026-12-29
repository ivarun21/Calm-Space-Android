import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('admin access required bug (29 Dec 2026)', () => {
  it('asal Admin auth email se Overview khulta hai, profile ka wait nahi', () => {
    const s = read('lib/adminAccountSafety.ts');
    expect(s).toContain('if (isAdminAccountEmail(authEmail)) return true;');
  });
  it('khaali profile jawab cache mein nahi chipakta', () => {
    const s = read('api/Profile.ts');
    expect(s).toContain('query.state.data ? 5 * 60 * 1000 : 0');
  });
});
