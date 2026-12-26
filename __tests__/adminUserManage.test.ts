import { readFileSync } from 'fs';
import { join } from 'path';
import {
  canDeleteUser, deleteUserAsAdmin, isReviewerAccount,
} from '@/lib/adminUserManage';

const admin = 'admin-1';
const student = {
  id: 'u1', name: 'Asha', email: 'asha@example.com',
  reg_no: 123, type: 'STUDENT',
};

describe('admin delete user guards', () => {
  it('allows deleting a normal user', () => {
    expect(canDeleteUser(admin, student)).toBe(true);
  });

  it('never allows deleting yourself', () => {
    expect(canDeleteUser(admin, { ...student, id: admin })).toBe(false);
  });

  it('never allows deleting an ADMIN account (one-admin lock)', () => {
    expect(canDeleteUser(admin, { ...student, type: 'ADMIN' })).toBe(false);
    expect(canDeleteUser(admin, {
      ...student, email: 'calmspaces.admin@sgtuniversity.org',
    })).toBe(false);
  });

  it('flags the Play reviewer account for the extra warning', () => {
    expect(isReviewerAccount({
      ...student, email: 'helpdesk.calmspaces+test1@sgtuniversity.org',
    })).toBe(true);
    expect(isReviewerAccount({ ...student, reg_no: 900000101 })).toBe(true);
    expect(isReviewerAccount(student)).toBe(false);
  });

  it('calls the RPC and reports success', async () => {
    const client = { rpc: jest.fn(async () => ({ data: true, error: null })) };
    await expect(deleteUserAsAdmin(admin, student, client))
      .resolves.toEqual({ ok: true });
    expect(client.rpc).toHaveBeenCalledWith('admin_delete_user', {
      target_user_id: 'u1',
    });
  });

  it('honestly reports not-switched-on when the migration is not live', async () => {
    const client = {
      rpc: jest.fn(async () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function' },
      })),
    };
    const result = await deleteUserAsAdmin(admin, student, client);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.notSwitchedOn).toBe(true);
      expect(result.error).toContain('not switched on');
    }
  });

  it('refuses before any RPC for self/ADMIN targets', async () => {
    const client = { rpc: jest.fn() };
    await deleteUserAsAdmin(admin, { ...student, id: admin }, client);
    await deleteUserAsAdmin(admin, { ...student, type: 'ADMIN' }, client);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe('admin cannot change passwords', () => {
  it('no reset link button or helper anywhere in admin panel', () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
    for (const f of [
      'components/admin/AdminUserCard.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'lib/adminUserManage.ts',
    ]) {
      expect(read(f)).not.toContain('Send Password Reset Link');
      expect(read(f)).not.toContain('sendPasswordResetLink');
    }
  });
});
