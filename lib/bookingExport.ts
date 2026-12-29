// Admin booking export (Varun, 29 Dec 2026): Filter ke side Export
// button se Excel download — all expert, all peer, ya ek expert/peer
// ki bookings, date (kab se kab tak) aur status ke saath.
// Privacy: booking reason/notes kabhi export mein nahi aata, sirf
// metadata (kaun, kiske saath, kab, status).

import type { AdminBooking } from './adminOverview';

export type ExportScope = 'all' | 'experts' | 'peers' | 'oneExpert' | 'onePeer';

export interface BookingExportOptions {
  scope: ExportScope;
  /** oneExpert/onePeer ke liye chuna hua naam. */
  name: string;
  /** YYYY-MM-DD, khaali = koi seema nahi. Session date par lagta hai. */
  fromDate: string;
  toDate: string;
  /** 'all' ya canonical status. */
  status: string;
}

export function isPeerBooking(booking: AdminBooking): boolean {
  return booking.sessionType === 'peer_listener';
}

export function bookingKindLabel(booking: AdminBooking): string {
  return isPeerBooking(booking) ? 'Peer' : 'Expert';
}

/** Export ke liye expert/peer ke naam, ginati ke saath, A-Z. */
export function exportNameOptions(
  bookings: AdminBooking[],
  kind: 'expert' | 'peer',
): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const b of bookings) {
    if ((kind === 'peer') !== isPeerBooking(b)) continue;
    counts.set(b.expertName, (counts.get(b.expertName) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function filterBookingsForExport(
  bookings: AdminBooking[],
  options: BookingExportOptions,
): AdminBooking[] {
  const name = options.name.trim().toLowerCase();
  return bookings.filter((b) => {
    const peer = isPeerBooking(b);
    if (options.scope === 'experts' && peer) return false;
    if (options.scope === 'peers' && !peer) return false;
    if (options.scope === 'oneExpert' && (peer || b.expertName.toLowerCase() !== name)) return false;
    if (options.scope === 'onePeer' && (!peer || b.expertName.toLowerCase() !== name)) return false;
    if (options.status !== 'all' && b.status !== options.status) return false;
    const day = (b.sessionDate || '').slice(0, 10);
    if (options.fromDate && day < options.fromDate) return false;
    if (options.toDate && day > options.toDate) return false;
    return true;
  }).sort((a, b) =>
    `${a.sessionDate} ${a.sessionTime}`.localeCompare(`${b.sessionDate} ${b.sessionTime}`));
}

export interface BookingExportSummaryRow {
  name: string;
  kind: string;
  total: number;
  pending: number;
  approved: number;
  complete: number;
  rejected: number;
  cancelled: number;
  students: string;
}

/** Har expert/peer: kitni booking, kis status ki, kin students ke saath. */
export function summarizeBookingsForExport(
  bookings: AdminBooking[],
): BookingExportSummaryRow[] {
  const rows = new Map<string, BookingExportSummaryRow & { studentSet: Set<string> }>();
  for (const b of bookings) {
    const kind = bookingKindLabel(b);
    const key = `${kind}:${b.expertName.toLowerCase()}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        name: b.expertName, kind, total: 0, pending: 0, approved: 0,
        complete: 0, rejected: 0, cancelled: 0, students: '',
        studentSet: new Set<string>(),
      };
      rows.set(key, row);
    }
    row.total += 1;
    if (b.status === 'pending') row.pending += 1;
    else if (b.status === 'approved') row.approved += 1;
    else if (b.status === 'complete') row.complete += 1;
    else if (b.status === 'rejected') row.rejected += 1;
    else if (b.status === 'cancelled') row.cancelled += 1;
    if (b.studentName) row.studentSet.add(b.studentName);
  }
  return [...rows.values()]
    .map(({ studentSet, ...row }) => ({
      ...row,
      students: [...studentSet].sort((a, b) => a.localeCompare(b)).join(', '),
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

const xmlEscape = (value: string): string => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function sheetXml(name: string, rows: (string | number)[][]): string {
  const body = rows.map((row, index) => {
    const cells = row.map((cell) => {
      const type = typeof cell === 'number' ? 'Number' : 'String';
      const style = index === 0 ? ' ss:StyleID="header"' : '';
      return `<Cell${style}><Data ss:Type="${type}">${xmlEscape(String(cell))}</Data></Cell>`;
    }).join('');
    return `<Row>${cells}</Row>`;
  }).join('');
  return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${body}</Table></Worksheet>`;
}

/**
 * Asli Excel file (SpreadsheetML .xls): pehli sheet Summary
 * (har expert/peer kitni booking, kin students ke saath), dusri
 * sheet saari bookings ek-ek karke. Bina koi nayi library ke.
 */
export function buildBookingExcel(bookings: AdminBooking[]): string {
  const summary = summarizeBookingsForExport(bookings);
  const summaryRows: (string | number)[][] = [
    ['Name', 'Type', 'Total bookings', 'Pending', 'Approved', 'Complete',
      'Rejected', 'Cancelled', 'Students'],
    ...summary.map((r) => [r.name, r.kind, r.total, r.pending, r.approved,
      r.complete, r.rejected, r.cancelled, r.students]),
  ];
  const bookingRows: (string | number)[][] = [
    ['Session date', 'Session time', 'Student', 'Expert / Peer', 'Type',
      'Status', 'Booked on'],
    ...bookings.map((b) => [
      b.sessionDate, b.sessionTime, b.studentName, b.expertName,
      bookingKindLabel(b), b.status, (b.createdAt || '').slice(0, 10),
    ]),
  ];
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<?mso-application progid="Excel.Sheet"?>'
    + '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"'
    + ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
    + '<Styles><Style ss:ID="header"><Font ss:Bold="1"/>'
    + '<Interior ss:Color="#EFE9FB" ss:Pattern="Solid"/></Style></Styles>'
    + sheetXml('Summary', summaryRows)
    + sheetXml('Bookings', bookingRows)
    + '</Workbook>';
}

export function bookingExportFileName(options: BookingExportOptions): string {
  const who = options.scope === 'oneExpert' || options.scope === 'onePeer'
    ? options.name.trim().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'bookings'
    : options.scope === 'experts' ? 'all-experts'
      : options.scope === 'peers' ? 'all-peers' : 'all-bookings';
  const range = options.fromDate || options.toDate
    ? `-${options.fromDate || 'start'}-to-${options.toDate || 'end'}` : '';
  return `calm-space-${who}${range}.xls`;
}
