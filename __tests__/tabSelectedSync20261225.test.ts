import * as fs from 'fs';
import * as path from 'path';

const tabBar = fs.readFileSync(
  path.join(__dirname, '..', 'components', 'GlassTabBar.tsx'),
  'utf8',
);
const migration = fs.readFileSync(
  path.join(
    __dirname,
    '..',
    'supabase',
    'migrations',
    '20261225_signup_profile_registration_fix.sql',
  ),
  'utf8',
);

describe('tab selected sync (25 Dec 2026)', () => {
  it('focus aate hi purana pending bhool kar khuli screen ka tab selected hota hai', () => {
    expect(tabBar).toContain('pendingRef.current = false;');
    expect(tabBar).toContain('setSelectedKey(activeKey);');
  });

  it('animation rukne par bhi pending saaf hota hai', () => {
    expect(tabBar).not.toContain('if (finished) onArrive?.();');
  });

  it('tap na chal raha ho to khuli screen ka tab hi selected dikhta hai', () => {
    expect(tabBar).toContain(
      'const effectiveSelectedKey = pendingRef.current ? selectedKey : activeKey;',
    );
  });
});

describe('signup profile registration fix (25 Dec 2026)', () => {
  it('aakhiri fallback bhi registration number le jata hai', () => {
    const lastResort = migration.slice(migration.indexOf('-- 4. Last resort'));
    expect(lastResort).toContain('registration_number');
    expect(lastResort).toContain('v_reg');
  });
});
