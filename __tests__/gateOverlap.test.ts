// Gates are their own opaque screens: the protected screen behind
// them must never show through or draw above the gate.
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
const pinGate = fs.readFileSync(
  path.join(root, 'components/RecoveryPinGate.tsx'),
  'utf8',
);

describe('gate overlap', () => {
  it('session and authenticator gates are opaque gradient screens', () => {
    expect(layout).not.toContain(
      "bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: 'transparent'",
    );
    // Role check fail par error screen nahi, sirf loading circle
    expect(layout).not.toContain('We could not verify your account type');
    expect(layout).toContain("zIndex: 90, elevation: 28");
    expect(layout).toContain('Authenticator code');
  });

  it('recovery PIN gate stays above the tab bar on Android too', () => {
    expect(pinGate).toContain('zIndex: 85, elevation: 26');
    expect(pinGate).toContain("backgroundColor: '#F1E7FA'");
  });
});
