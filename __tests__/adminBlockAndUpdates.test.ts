import { readFileSync } from 'fs';
import { join } from 'path';
import {
  changeUserRole, setAdminBlock, fetchAuthenticatorUserIds,
  fetchAdminBlockedStatus, updateAnnouncement, isMissingRpcError,
  roleChangeErrorMessage, ADMIN_BLOCKED_MESSAGE,
} from '@/lib/adminUpdates';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

describe('admin role change (point 9)', () => {
  it('RPC raaste se role badalta hai aur saved type jaanchta hai', async () => {
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push([name, args]);
        return { data: { id: USER, type: 'PEER' }, error: null };
      },
    };
    await expect(changeUserRole(ADMIN, USER, 'PEER', client))
      .resolves.toEqual({ ok: true, via: 'rpc' });
    expect(calls).toEqual([['admin_set_user_role', { target_user_id: USER, new_type: 'PEER' }]]);
  });

  it('khud ka role aur ADMIN role yahan se kabhi nahi badalta', async () => {
    const client = { rpc: async () => { throw new Error('should not be called'); } };
    await expect(changeUserRole(ADMIN, ADMIN, 'PEER', client))
      .resolves.toMatchObject({ ok: false });
    await expect(changeUserRole(ADMIN, USER, 'ADMIN', client))
      .resolves.toMatchObject({ ok: false });
  });

  it('RPC na mile to seedha profiles update kabhi nahi, saaf fail', async () => {
    let directTried = false;
    const client = {
      rpc: async () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function' },
      }),
      from: () => { directTried = true; throw new Error('no'); },
    };
    const result = await changeUserRole(ADMIN, USER, 'EXPERT', client);
    expect(result.ok).toBe(false);
    expect(directTried).toBe(false);
  });

  it('asli RPC error par fallback nahi chalta aur raw error nahi dikhta', async () => {
    let directTried = false;
    const client = {
      rpc: async () => ({ data: null, error: { code: '42501', message: 'permission denied raw' } }),
      from: () => { directTried = true; throw new Error('no'); },
    };
    const result = await changeUserRole(ADMIN, USER, 'PEER', client);
    expect(result.ok).toBe(false);
    expect(directTried).toBe(false);
    if (!result.ok) expect(result.error).not.toMatch(/42501|permission denied raw/i);
  });

  it('server ki rok saaf English wajah ban kar aati hai (20 Dec deep scan)', async () => {
    const client = {
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'Only admin can change user roles' },
      }),
    };
    const result = await changeUserRole(ADMIN, USER, 'PEER', client);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/does not have permission/i);
    expect(roleChangeErrorMessage({ message: 'User not found' }))
      .toMatch(/not found/i);
    expect(roleChangeErrorMessage({ message: 'Role change timed out after 15 seconds' }))
      .toMatch(/internet/i);
    expect(roleChangeErrorMessage(null)).toMatch(/try again/i);
  });

  it('role change request latke nahi, timeout hai aur panel chup nahi rukta', () => {
    const updates = read('lib/adminUpdates.ts');
    expect(updates).toContain("client.rpc('admin_set_user_role'");
    expect(updates).toContain('withNetworkTimeout');
    const safety = read('lib/adminAccountSafety.ts');
    expect(safety).toContain('withNetworkTimeout(supabase.auth.getUser()');
    const hook = read('src/features/admin/hooks/useAdminUsers.ts');
    expect(hook).toContain('One role change is already in progress.');
    expect(hook).toContain('This user was not found. Refresh the list and try again.');
    expect(hook).not.toContain("text2: 'Refresh and try again.' });\n      return false;\n    } finally");
  });
});

describe('admin block = login band (point 11+13)', () => {
  it('block/unblock RPC se hota hai', async () => {
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push([name, args]);
        return { data: (args as { blocked: boolean }).blocked, error: null };
      },
    };
    await expect(setAdminBlock(ADMIN, USER, true, client))
      .resolves.toEqual({ ok: true, via: 'rpc' });
    await expect(setAdminBlock(ADMIN, USER, false, client))
      .resolves.toEqual({ ok: true, via: 'rpc' });
    expect(calls).toEqual([
      ['admin_set_user_block', { target_user_id: USER, blocked: true }],
      ['admin_set_user_block', { target_user_id: USER, blocked: false }],
    ]);
  });

  it('migration baaki ho to fallback jhoothi safalta nahi, duplicate par bhi notSwitchedOn', async () => {
    const inserts: unknown[] = [];
    const client = {
      rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
      from: (table: string) => table === 'profiles'
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: USER, type: 'STUDENT', email: 'student@sgtuniversity.org' },
                  error: null,
                }),
              }),
            }),
          }
        : {
            insert: async (rows: unknown) => {
              inserts.push(rows);
              return { error: { code: '23505', message: 'duplicate' } };
            },
            delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
          },
    };
    // Sirf user_blocks row se login band nahi hota, isliye Admin ko
    // "blocked ho gaya" kabhi nahi dikhna chahiye; row phir bhi
    // rakhi jaati hai taaki migration par backfill ho jaaye.
    await expect(setAdminBlock(ADMIN, USER, true, client)).resolves.toEqual({
      ok: false,
      notSwitchedOn: true,
      error: expect.stringContaining('not switched on'),
    });
    expect(inserts).toEqual([[{ blocker_id: ADMIN, blocked_id: USER }]]);
    await expect(setAdminBlock(ADMIN, USER, false, client)).resolves.toEqual({
      ok: false,
      notSwitchedOn: true,
      error: expect.stringContaining('not switched on'),
    });
  });

  it('admin khud ko block nahi kar sakta', async () => {
    const client = { rpc: async () => { throw new Error('should not be called'); } };
    await expect(setAdminBlock(ADMIN, ADMIN, true, client))
      .resolves.toMatchObject({ ok: false });
  });

  it('blocked jaanch: RPC, phir column, dono na hon to login nahi rukta', async () => {
    await expect(fetchAdminBlockedStatus(USER, {
      rpc: async () => ({ data: true, error: null }),
    })).resolves.toBe(true);
    await expect(fetchAdminBlockedStatus(USER, {
      rpc: async () => ({ data: null, error: { code: 'PGRST202' } }),
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: { is_admin_blocked: true }, error: null }) }),
        }),
      }),
    })).resolves.toBe(true);
    await expect(fetchAdminBlockedStatus(USER, {
      rpc: async () => ({ data: null, error: { code: 'PGRST202' } }),
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703' } }) }),
        }),
      }),
    })).resolves.toBe(false);
  });

  it('login aur chalu session dono par blocked jaanch hai', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('fetchAdminBlockedStatus(signInData.user.id)');
    expect(login).toContain('fetchAdminBlockedStatus(session.user.id)');
    expect(login).toContain('ADMIN_BLOCKED_MESSAGE');
    const provider = read('src/providers/AuthProvider.tsx');
    expect(provider).toContain('fetchAdminBlockedStatus(sessionUserId)');
    expect(provider).toContain('admin_block_watch_');
    expect(provider).toContain('180_000');
    expect(provider).toContain("signOut({ scope: 'local' })");
  });

  it('student/peer personal block alag hai, usse login band nahi', () => {
    const safety = read('lib/userSafety.ts');
    expect(safety).toContain('export async function blockUser');
    expect(safety).not.toContain('is_admin_blocked');
    const toggle = read('lib/useAdminBlockToggle.ts');
    expect(toggle).toContain('setAdminBlock(adminId, targetId, !isBlocked)');
    expect(toggle).toContain('will be signed out');
    expect(toggle).toContain('old messages will stay visible');
  });
});

describe('block ke baad messages hide nahi (point 11+13)', () => {
  it('inbox, chat aur expert consultations mein blocked filter nahi hai', () => {
    const inbox = read('src/features/student/screens/MessagesScreen.tsx');
    expect(inbox).not.toContain('blockedIds.has(message.sender_id)');
    expect(inbox).not.toContain('filter(msg => !blockedIds.has(msg.sender_id))');
    // Three dots me Block/Unblock hai, lekin conversation chhupti nahi
    expect(inbox).toContain("'Unblock User' : 'Block User'");
    const chat = read('src/features/student/screens/ChatScreen.tsx');
    expect(chat).not.toContain('isContactBlocked && message.sender_id');
    expect(chat).toContain('Their old messages stay visible');
    const expert = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(expert).not.toContain('filter(c => !blockedIds.has(c.sender_id))');
    expect(expert).not.toContain('!blockedIdsRef.current.has(partnerId)');
    const search = read('src/features/shared/screens/NewChatScreen.tsx');
    expect(search).not.toContain('blockedIds');
  });

  it('admin community mein bhi kuch nahi chhupta', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).not.toContain('filterBlockedContent');
    expect(home).toContain('data={posts}');
  });
});

describe('admin messages proper (point 8)', () => {
  it('notification tap seedha chat kholta hai, inbox param par nahi atakta', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("pathname: '/admin/chat'");
    expect(home).not.toContain("pathname: '/admin/message',\n        params: { participantId: senderId }");
  });

  it('inbox ki doosri phenki jaane wali query hati, nickname dikhta hai', () => {
    const inbox = read('src/features/student/screens/MessagesScreen.tsx');
    expect(inbox).not.toContain('loadConversations');
    expect(inbox).toContain('aliases[item.sender_id] || item.sender_name');
    expect(inbox).toContain('void loadAliases(Array.from(participantIds), sequence)');
  });

  it('chat header naam profile se bhi aata hai, admin block chat se bhi admin-block hai', () => {
    const chat = read('src/features/student/screens/ChatScreen.tsx');
    expect(chat).toContain('participantPublicName');
    expect(chat).toContain('toggleAdminBlock(');
    expect(chat).toContain("=== 'ADMIN'");
  });
});

describe('authenticator button sirf setup walon par (point 10)', () => {
  it('RPC se sirf ids milti hain; RPC na ho to null (button sab par nahi)', async () => {
    await expect(fetchAuthenticatorUserIds(ADMIN, {
      rpc: async () => ({ data: [{ user_id: USER }], error: null }),
    })).resolves.toEqual(new Set([USER]));
    await expect(fetchAuthenticatorUserIds(ADMIN, {
      rpc: async () => ({ data: null, error: { code: 'PGRST202' } }),
    })).resolves.toBeNull();
    await expect(fetchAuthenticatorUserIds(null, {
      rpc: async () => ({ data: [], error: null }),
    })).resolves.toBeNull();
  });

  it('card par button hasAuthenticator se bandha hai, fallback note hai', () => {
    const card = read('components/admin/AdminUserCard.tsx');
    expect(card).toContain('hasAuthenticator && !isSelf && !isAdmin');
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('hasAuthenticator={authenticatorIds ? authenticatorIds.has(user.id) : null}');
    expect(home).toContain('Remove Authenticator button is hidden');
    expect(home).toContain('markAuthenticatorRemoved(user.id)');
  });
});

describe('announcement edit pakka (point 9)', () => {
  const edit = {
    id: 'ann-1', title: 'T', message: 'M',
    receiver_type: 'STUDENT', priority: 'normal',
  };
  it('RPC raaste se save aur row jaanch', async () => {
    const client = {
      rpc: async () => ({ data: { id: 'ann-1', title: 'T', message: 'M' }, error: null }),
    };
    await expect(updateAnnouncement(edit, client))
      .resolves.toMatchObject({ ok: true, via: 'rpc' });
  });
  it('migration baaki ho to seedha update fallback', async () => {
    const client = {
      rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
      from: () => ({
        update: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: { id: 'ann-1', title: 'T', message: 'M' }, error: null }),
            }),
          }),
        }),
      }),
    };
    await expect(updateAnnouncement(edit, client))
      .resolves.toMatchObject({ ok: true, via: 'direct' });
  });
  it('api layer helper istemal karti hai', () => {
    expect(read('api/Notifications.ts')).toContain('updateAnnouncement({');
  });
});

describe('migration: admin block + updates', () => {
  const sql = read('supabase/migrations/20261216_admin_block_login_and_updates.sql');
  it('live apply nahi, numbered asar likha hai', () => {
    expect(sql).toContain('NOT applied live yet');
    expect(sql).toContain('Asar, number se:');
  });
  it('admin block par session khatm, naya session roka, unblock par khulta hai', () => {
    expect(sql).toContain('is_admin_blocked');
    expect(sql).toContain('kill_user_sessions');
    expect(sql).toContain('delete from auth.sessions');
    expect(sql).toContain('delete from auth.refresh_tokens');
    expect(sql).toContain('guard_admin_blocked_session');
    expect(sql).toContain('admin_set_user_block');
    expect(sql).toContain('am_i_admin_blocked');
    // Peer/expert block se login band nahi: sync sirf ADMIN blocker par.
    expect(sql).toContain("v_blocker_type = 'ADMIN'");
  });
  it('blocked user khud ko unblock nahi kar sakta, admin block nahi hota', () => {
    expect(sql).toContain('new.is_admin_blocked is distinct from old.is_admin_blocked');
    expect(sql).toContain('The admin account cannot be blocked');
    expect(sql).toContain('Admin cannot block themselves');
  });
  it('role/announcement/authenticator RPC admin-jaanch ke saath hain', () => {
    expect(sql).toContain('admin_set_user_role');
    expect(sql).toContain("new_type not in ('STUDENT', 'PEER', 'EXPERT')");
    expect(sql).toContain('update_announcement');
    expect(sql).toContain('admin_list_authenticator_users');
    expect(sql).toContain("f.status = 'verified'");
    // Secret kabhi bahar nahi: sirf user_id select hota hai.
    expect(sql).toContain('select distinct f.user_id');
    expect(sql).not.toContain('f.secret');
    expect(sql).toContain('revoke all');
    expect(sql).toContain('to authenticated');
  });
  it('audit fail ho to bhi role change nahi rukta', () => {
    const guard = sql.slice(sql.indexOf('guard_profile_type_change'));
    expect(guard).toContain('exception when others then null');
  });
  it('isMissingRpcError sirf missing function ko pehchanta hai', () => {
    expect(isMissingRpcError({ code: 'PGRST202' })).toBe(true);
    expect(isMissingRpcError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingRpcError(null)).toBe(false);
  });
});

describe('admin role/block privacy fix (21 Dec)', () => {
  const fixSql = read('supabase/migrations/20261221_admin_role_block_privacy_fix.sql');
  it('sirf type/block column khulte hain, Admin row safe', () => {
    expect(fixSql).toContain('profiles_update_admin_role_block');
    expect(fixSql).toContain("'type', 'is_admin_blocked', 'admin_blocked_at'");
    expect(fixSql).toContain('PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE');
    expect(fixSql).toContain('The Calm Space admin account cannot be blocked');
    expect(fixSql).toContain("new_type not in ('STUDENT', 'PEER', 'EXPERT')");
  });
  it('block rok ki wajah saaf dikhti hai, generic nahi', async () => {
    const client = {
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'Only admin can block a user this way' },
      }),
    };
    await expect(setAdminBlock(ADMIN, USER, true, client)).resolves.toEqual({
      ok: false,
      error: 'This account does not have permission to block users. Sign in with the Support Team account and try again.',
    });
  });
});

describe('expert block = account block (23 Dec)', () => {
  const sql = read('supabase/migrations/20261223_expert_block_logout.sql');

  it('blocked login message Support Team ke saath hai, Admin shabd nahi', () => {
    expect(ADMIN_BLOCKED_MESSAGE).toBe(
      'Your account is blocked. Please contact the Support Team.');
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    // Server session-guard login roke to bhi wahi message.
    expect(login).toContain("lowerMessage.includes('account blocked')");
    expect(login).toContain('message: ADMIN_BLOCKED_MESSAGE');
  });

  it('expert ke dono block button account block ki chetaavni dete hain', () => {
    const prompt = read('lib/reportPrompt.ts');
    expect(prompt).toContain('They will be signed out and will not be able to sign in');
    const consultations = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(consultations).toContain("['STUDENT', 'PEER'].includes(partnerType.toUpperCase())");
    expect(consultations).toContain('menuTarget.sender_type');
    const expertHome = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(expertHome).toContain("(menuPost.author_type ?? '').toUpperCase()");
    expect(expertHome).toContain('They have been signed out and cannot sign in');
  });

  it('SQL: expert sirf student/peer ko account-block kare, session khatm', () => {
    expect(sql).toContain('Varun ki haan ke bina live par mat lagao');
    expect(sql).toContain("v_blocker_type = 'EXPERT'");
    expect(sql).toContain("in ('STUDENT', 'PEER')");
    expect(sql).toContain('kill_user_sessions(new.blocked_id)');
    expect(sql).toContain('sync_admin_block_from_user_blocks');
    expect(sql).toContain('admin_set_user_block');
    // Guard expert ko type/personal details kabhi nahi deta.
    expect(sql).toContain('PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE');
    expect(sql).toContain('The Calm Space admin account cannot be blocked');
    // Purane expert block backfill nahi hote.
    expect(sql).toContain('Purane Expert block backfill nahi hote');
  });
});
