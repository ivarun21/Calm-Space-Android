import { buildHelpMessageRow, helpSendErrorMessage } from '@/lib/helpMessage';

describe('help message', () => {
  it('builds a trimmed row with matching timestamps', () => {
    const now = new Date('2026-12-15T02:30:00.000Z');
    expect(buildHelpMessageRow('  login nahi ho raha  ', now)).toEqual({
      message: 'login nahi ho raha',
      created_at: '2026-12-15T02:30:00.000Z',
      updated_at: '2026-12-15T02:30:00.000Z',
      sender_id: null,
      sender_name: null,
      sender_type: null,
    });
    expect(buildHelpMessageRow('help', now, { id: 'u1', name: ' Varun ', type: 'student' }))
      .toMatchObject({ sender_id: 'u1', sender_name: 'Varun', sender_type: 'STUDENT' });
  });

  it('never surfaces raw RLS errors to the user', () => {
    const message = helpSendErrorMessage({ code: '42501' });
    expect(message).toContain('not being accepted');
    expect(message).not.toContain('row level security');
    expect(message).not.toContain('help"');
  });

  it('uses a generic retry message for other failures', () => {
    expect(helpSendErrorMessage({ code: 'PGRST000' })).toContain('check your connection');
    expect(helpSendErrorMessage(null)).toContain('check your connection');
  });
});
