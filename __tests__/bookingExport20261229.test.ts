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
