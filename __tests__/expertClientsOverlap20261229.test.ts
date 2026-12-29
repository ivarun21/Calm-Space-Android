import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Expert My Clients mein accept/complete par
// UI overlap hota tha. Wajah: pending/approved par 3 button ek row
// mein minWidth 104 ke saath card se zyada jagah lete the.
describe('expert clients overlap 2026-12-29', () => {
  const screen = read('src/features/expert/screens/ExpertClientsScreen.tsx');

  it('pending aur approved dono mein do button ek saaf row mein', () => {
    expect(screen.match(/<View style=\{styles\.actionRow\}>/g)).toHaveLength(2);
    expect(screen).toContain('>Approve</Text>');
    expect(screen).toContain('>Reject</Text>');
    expect(screen).toContain('>Complete</Text>');
    expect(screen).toContain('>Cancel</Text>');
    expect(screen).toContain('>Delete</Text>');
  });

  it('button card se bahar nahi jayenge, Delete neeche full width', () => {
    expect(screen).not.toContain('minWidth: 104');
    expect(screen).toContain("flexDirection: 'column'");
    expect(screen).toMatch(/actionButton: \{[\s\S]*?minWidth: 0,/);
    expect(screen).toMatch(/deleteButton: \{[\s\S]*?alignSelf: 'stretch',/);
  });

  it('status badge aur chat button overlap nahi karenge', () => {
    expect(screen).toMatch(/sessionStatusBadge: \{[\s\S]*?flexShrink: 1,[\s\S]*?minWidth: 0,/);
    expect(screen).toMatch(/chatIconButton: \{[\s\S]*?flexShrink: 0,/);
    expect(screen).toMatch(/detailContent: \{[\s\S]*?minWidth: 0,/);
  });
});
