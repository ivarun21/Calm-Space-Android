import { readFileSync } from 'fs';
import { join } from 'path';
import { normalizeAdminBooking } from '../lib/adminOverview';
import {
  buildBookingExcel, exportNameOptions, filterBookingsForExport,
  summarizeBookingsForExport,
} from '../lib/bookingExport';

const row = (over: Record<string, unknown> = {}) => normalizeAdminBooking({
  id: 'b1', student_name: 'Asha', expert_name: 'Dr Meena',
  session_date: '2026-12-20', session_time: '10:00', status: 'complete',
  session_type: 'expert', created_at: '2026-12-19T10:00:00Z', ...over,
});

const list = [
  row(),
  row({ id: 'b2', student_name: 'Ravi', status: 'pending', session_date: '2026-12-28' }),
  row({ id: 'b3', expert_name: 'Peer Kabir', session_type: 'peer_listener', status: 'approved' }),
];

describe('booking export', () => {
  it('all experts / all peers / one name', () => {
    const base = { name: '', fromDate: '', toDate: '', status: 'all' };
    expect(filterBookingsForExport(list, { ...base, scope: 'experts' })).toHaveLength(2);
    expect(filterBookingsForExport(list, { ...base, scope: 'peers' })).toHaveLength(1);
    expect(filterBookingsForExport(list,
      { ...base, scope: 'oneExpert', name: 'dr meena' })).toHaveLength(2);
    expect(exportNameOptions(list, 'peer')).toEqual([{ name: 'Peer Kabir', count: 1 }]);
  });

  it('date range and status', () => {
    const rows = filterBookingsForExport(list, {
      scope: 'all', name: '', fromDate: '2026-12-21', toDate: '2026-12-31',
      status: 'pending',
    });
    expect(rows.map((r) => r.id)).toEqual(['b2']);
  });

  it('summary counts and students, excel has both sheets', () => {
    const summary = summarizeBookingsForExport(list);
    expect(summary[0]).toMatchObject({ name: 'Dr Meena', total: 2, complete: 1, pending: 1 });
    expect(summary[0].students).toContain('Asha');
    const excel = buildBookingExcel(list);
    expect(excel).toContain('ss:Name="Summary"');
    expect(excel).toContain('ss:Name="Bookings"');
    expect(excel).toContain('Dr Meena');
  });
});

describe('booking export compact UI', () => {
  const source = readFileSync(
    join(__dirname, '..', 'components', 'admin', 'AdminOverview.tsx'), 'utf8');

  it('who date status alag popup mein, chhoti screen par', () => {
    expect(source).toContain("useState<'scope' | 'date' | 'status' | null>(null)");
    expect(source).toContain('exportPickerOverlay');
    expect(source).toContain("['all', 'All bookings'], ['experts', 'All Experts']");
    expect(source).toContain("['all', 'All time'], ['today', 'Today'], ['7d', 'Last 7 days']");
    expect(source).toContain("'30d', 'Last 30 days'");
    expect(source).not.toContain('styles.chipRow');
  });

  it('naam list scroll, download button fixed footer', () => {
    expect(source).toContain('styles.exportNameScroll');
    expect(source).not.toContain('.slice(0, 6)');
    expect(source).toContain('Fixed footer: list kitni bhi lambi ho');
    expect(source).toMatch(/downloadBtn: \{[^}]*flexShrink: 0/);
    expect(source).toMatch(/exportCard: \{ maxHeight: '88%'/);
    expect(source).not.toContain('exportSpacer');
    expect(source).toContain('Math.min(Math.max(exportNames.length, 1), 5) * 52 - 8');
    expect(source).toContain('<DateField label="From date"');
    expect(source).toContain('useKeyboardComposerInset');
    expect(source).toContain('paddingBottom: 16 + exportKeyboardInset');
    expect(source).toContain('Animated.timing(exportAnim');
    expect(source).toContain('LayoutAnimation.Presets.easeInEaseOut');
  });
});
