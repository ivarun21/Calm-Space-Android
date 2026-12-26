// Toggle OFF test fail (Varun, 25 Dec 2026): bina phone code
// wale purane bundle ko manifest mil raha tha, isliye OFF wale
// phone par bhi update aa gaya. Ab code na ho to bhi no update.
import { readFileSync } from 'fs';
import { join } from 'path';

const fn = readFileSync(
  join(__dirname, '..', 'supabase/functions/ota-manifest/index.ts'),
  'utf8',
);

describe('toggle OFF par update kabhi nahi', () => {
  it('bina phone code ke manifest nahi milta', () => {
    expect(fn).toContain('if (!phoneCode ||');
    expect(fn).not.toContain('if (phoneCode &&');
  });

  it('server se pakka haan na mile to no update', () => {
    expect(fn).toContain('updateAllowedForPhone(phoneCode, parsed.id)');
    expect(fn).toContain('return noUpdate()');
  });
});
