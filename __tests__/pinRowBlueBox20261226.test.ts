import * as fs from 'fs';
import * as path from 'path';

// Varun (26 Dec 2026): Register ke baad Security PIN page par
// dono row (PIN + Confirm) ke pehle box blue dikhte the.
// Sirf upar wali row ka box blue ho; Confirm row par tap kar
// dein to bhi number upar wali row ke first box se shuru ho.
// Upar wala PIN poora ho jaye tabhi Confirm row blue hogi.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('PIN page blue box sirf ek row mein (26 Dec 2026)', () => {
  it('PinBoxes blue box sirf active row mein dikhata hai', () => {
    const boxes = read('components/PinBoxes.tsx');
    expect(boxes).toContain('active = true');
    expect(boxes).toContain(
      'active && (value.length === i || (value.length === 6 && i === 5)) && styles.boxActive',
    );
    // Row tap pehle parent ko milta hai, redirect ho sake.
    expect(boxes).toContain('if (onRowPress?.()) return;');
    // Keyboard wala purana fix waisa hi.
    expect(boxes).toContain('onPressIn={openKeyboard}');
  });

  it('set PIN page par pehle upar wali row active hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain("useState<'pin' | 'confirm'>('pin')");
    expect(gate).toContain("active={pinRow === 'pin'}");
    expect(gate).toContain("active={pinRow === 'confirm' && pin.length === 6}");
  });

  it('Confirm par pehle tap ho to focus upar wali row par jata hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const confirm = gate.slice(gate.indexOf('label="Confirm PIN"'));
    expect(confirm).toContain('if (pin.length < 6)');
    expect(confirm).toContain("setPinRow('pin')");
    expect(confirm).toContain('pinInputRef.current?.focus()');
    // Upar wala poora na ho to Confirm mein number bhi nahi jayega.
    expect(confirm).toContain('if (pin.length < 6) { setPinRow');
  });

  it('upar wala PIN poora hote hi Confirm row ki baari aati hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain("else { setPinRow('confirm'); confirmPinRef.current?.focus(); }");
  });

  it('Security PIN page par PIN hamesha visible rahega', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    // Set PIN, Confirm PIN aur Enter PIN: teeno par digit dikhega,
    // band gola nahi (Varun, 26 Dec 2026).
    expect(gate).toContain('label="Security PIN" value={pin} autoFocus showDigits');
    expect(gate).toContain('label="Confirm PIN" value={confirmPin} showDigits');
    expect(gate).toContain('label="Security PIN" value={pin} onChange={setPin} autoFocus showDigits');
  });
});
