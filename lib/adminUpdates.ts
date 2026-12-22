// Admin updates jo sach mein save hon (16 Dec 2026).
//
// Pehle admin role change seedha profiles UPDATE tha, purane type par
// eq() ke saath: list/cache purana ho to 0 row milti thi, RLS admin ko
// roke to bhi 0 row (koi error nahi) — dono haal mein "Role change
// failed" aata tha, wajah kabhi dikhti nahi thi. Announcement edit aur
// block bhi isi tarah chup-chaap ruk sakte the.
//
// Ab pehla raasta security-definer RPC hai (migration
// 20261216_admin_block_login_and_updates.sql): server khud admin
// jaanchta hai aur RLS ke purane niyam beech mein nahi aate.
// Migration live na ho to purana seedha raasta fallback hai, lekin
// purane type wali eq() shart ke bina, aur 0 row par dobara padh kar
// pakka kiya jata hai ki asal mein kya save hai. Raw error user ko
// kabhi nahi dikhta.

import { supabase } from './supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from './networkTimeout';

// Ek hi Admin account hai. Email yahan local rakha hai taaki
// adminAccountSafety/adminUserManage se import cycle na bane;
// asal const lib/adminUserManage.ts mein hai, dono ek rakho.
const ADMIN_ACCOUNT_EMAIL = 'calmspaces.admin@sgtuniversity.org';

function isAdminAccount(target: { type?: unknown; email?: unknown }): boolean {
  return target.type === 'ADMIN'
    || (typeof target.email === 'string' && target.email.trim().toLowerCase() === ADMIN_ACCOUNT_EMAIL);
}

export interface AdminUpdateError {
  code?: string;
  message?: string;
}

/** RPC abhi live nahi hai (migration baaki) — tabhi fallback chalega. */
export function isMissingRpcError(error: AdminUpdateError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  const message = (error.message ?? '').toLowerCase();
  return message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'));
}

export type AdminRole = 'STUDENT' | 'PEER' | 'EXPERT';

export function isAdminAssignableRole(value: unknown): value is AdminRole {
  return value === 'STUDENT' || value === 'PEER' || value === 'EXPERT';
}

/** RPC ka jawab row, row-list, type string ya boolean — sab samjho. */
export function roleFromRpcResult(data: unknown): string | null {
  if (typeof data === 'string') return data.toUpperCase();
  if (Array.isArray(data)) return data.length ? roleFromRpcResult(data[0]) : null;
  if (data && typeof data === 'object') {
    const type = (data as { type?: unknown }).type;
    return typeof type === 'string' ? type.toUpperCase() : null;
  }
  return null;
}

export type ChangeUserRoleResult =
  | { ok: true; via: 'rpc' | 'direct' }
  | { ok: false; error: string };

const ROLE_FAILED = 'Role could not be changed right now. Please try again.';

/**
 * Server ki rok ko aam English mein batao, raw error kabhi nahi.
 * Pehle har wajah par ek hi "try again" aata tha, isliye Admin ko
 * pata hi nahi chalta tha ki rok kahan lagi (20 Dec deep scan).
 */
export function roleChangeErrorMessage(
  error: AdminUpdateError | null | undefined,
): string {
  const message = (error?.message ?? '').toLowerCase();
  if (message.includes('only admin can change') ||
      message.includes('only an admin can change') ||
      error?.code === '42501') {
    return 'This account does not have permission to change roles. Sign in with the Support Team account and try again.';
  }
  if (message.includes('own role')) {
    return 'You cannot change your own role from here.';
  }
  if (message.includes('admin account role cannot be changed')) {
    return 'The Support Team account role cannot be changed from here.';
  }
  if (message.includes('user not found')) {
    return 'This user was not found. Refresh the list and try again.';
  }
  if (message.includes('timed out') || message.includes('timeout')) {
    return 'The change took too long. Check your internet and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'No internet connection. Check your internet and try again.';
  }
  return ROLE_FAILED;
}

/**
 * Admin dusre user ka role badle. Khud ka aur ADMIN ka role yahan se
 * kabhi nahi badalta; naya signup hamesha STUDENT hi rehta hai.
 */
export async function changeUserRole(
  adminId: string | null | undefined,
  targetId: string | null | undefined,
  newType: string,
  client: any = supabase,
): Promise<ChangeUserRoleResult> {
  if (!adminId || !targetId || adminId === targetId || !isAdminAssignableRole(newType)) {
    return { ok: false, error: 'This role cannot be changed from here.' };
  }
  try {
    // Timeout pakka: pehle ye request latak jaaye to modal ke button
    // hamesha band rehte the aur dobara try bhi nahi hota tha.
    const rpc = await withNetworkTimeout<{ data: unknown; error: AdminUpdateError | null }>(
      client.rpc('admin_set_user_role', {
        target_user_id: targetId,
        new_type: newType,
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Role change',
    );
    if (!rpc.error) {
      // Safalta sirf tab, jab wapas aayi row ka type sach mein naya
      // type ho aur row mein id ho to woh isi user ki ho. Sirf
      // true, khaali jawab ya purana type safalta ka saboot nahi
      // hai — pehle aise jawab par bhi "ho gaya" dikh jata tha,
      // jabki role asal mein badla hi nahi hota tha.
      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      const savedType = roleFromRpcResult(rpc.data);
      const rowId = row && typeof row === 'object'
        ? (row as { id?: unknown }).id
        : undefined;
      if (savedType === newType &&
          (rowId === undefined || rowId === null ||
            String(rowId) === String(targetId))) {
        return { ok: true, via: 'rpc' };
      }
      return { ok: false, error: ROLE_FAILED };
    }
    if (!isMissingRpcError(rpc.error)) {
      return { ok: false, error: roleChangeErrorMessage(rpc.error) };
    }
  } catch (error) {
    return {
      ok: false,
      error: roleChangeErrorMessage(
        error instanceof Error ? { message: error.message } : null,
      ),
    };
  }

  // Role sirf RPC se badlega (20 Dec lock): seedha profiles UPDATE
  // band hai, personal details admin kabhi nahi chhooyega.
  return { ok: false, error: ROLE_FAILED };
}

export type SetAdminBlockResult =
  | { ok: true; via: 'rpc' | 'direct' }
  | { ok: false; error: string; notSwitchedOn?: true };

const BLOCK_FAILED = 'Block could not be saved right now. Please try again.';
const BLOCK_NOT_SWITCHED_ON =
  'Blocking is not switched on yet, so this change could not be saved. Please try again later.';

/** Server ki rok saaf English mein, raw error kabhi nahi. */
function blockErrorMessage(error: unknown): string {
  const raw = error instanceof Error
    ? error.message
    : (error as AdminUpdateError | null)?.message ?? '';
  const message = raw.toLowerCase();
  if (message.includes('cannot block this user')) {
    return 'You can block students and peer listeners only.';
  }
  if (message.includes('only admin can block') ||
      message.includes('permission denied') ||
      (error as AdminUpdateError | null)?.code === '42501') {
    return 'This account does not have permission to block users. Sign in with the Support Team account and try again.';
  }
  if (message.includes('admin account cannot be blocked') ||
      message.includes('cannot block themselves')) {
    return 'The Support Team account cannot be blocked from here.';
  }
  if (message.includes('user not found')) {
    return 'This user was not found. Refresh the list and try again.';
  }
  if (message.includes('timed out') || message.includes('timeout')) {
    return 'The change took too long. Check your internet and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'No internet connection. Check your internet and try again.';
  }
  return BLOCK_FAILED;
}

/**
 * Admin block/unblock. RPC live ho to wahi profiles.is_admin_blocked
 * lagata hai, user ke saare session khatm karta hai aur user_blocks
 * row bhi rakhta hai (UI ki blocked list wahi se aati hai).
 * Migration baaki ho to sirf user_blocks row banti hai — usse login
 * band nahi hota, isliye woh safalta kabhi nahi hai: jawab hamesha
 * notSwitchedOn wali nakami hai, taaki Admin ko jhootha "blocked
 * ho gaya" na dikhe. Row isliye rakhi jaati hai ki migration
 * lagte hi purani admin block rows backfill ho jaayein.
 */
export async function setAdminBlock(
  adminId: string | null | undefined,
  targetId: string | null | undefined,
  blocked: boolean,
  client: any = supabase,
): Promise<SetAdminBlockResult> {
  if (!adminId || !targetId || adminId === targetId) {
    return { ok: false, error: 'This user cannot be blocked from here.' };
  }
  try {
    const rpc = await withNetworkTimeout<{ data: unknown; error: AdminUpdateError | null }>(
      client.rpc('admin_set_user_block', {
        target_user_id: targetId,
        blocked,
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Block change',
    );
    // Safalta sirf tab jab server wahi haalat wapas kare jo
    // maangi thi; khaali/ulta jawab safalta nahi hai.
    if (!rpc.error && rpc.data === blocked) return { ok: true, via: 'rpc' };
    if (!rpc.error) return { ok: false, error: BLOCK_FAILED };
    if (!isMissingRpcError(rpc.error)) {
      return { ok: false, error: blockErrorMessage(rpc.error) };
    }
  } catch (error) {
    return { ok: false, error: blockErrorMessage(error) };
  }

  // Fallback se pehle pakka karo ki target wahi ek Admin account
  // to nahi (role Student/Peer/Expert kiya ho tab bhi). Server
  // RPC ye rok khud lagata hai; fallback mein ye jaanch yahin
  // hogi, warna Admin account par block row ban sakti thi.
  // Jaanch hi na ho paaye to aage mat badho.
  try {
    const { data: target, error: targetError } = await withNetworkTimeout<{
      data: { id?: unknown; type?: unknown; email?: unknown } | null;
      error: unknown;
    }>(
      client.from('profiles').select('id, type, email').eq('id', targetId).maybeSingle(),
      AUTH_TIMEOUTS.lookupMs,
      'Block change',
    );
    if (targetError || !target) return { ok: false, error: BLOCK_FAILED };
    if (isAdminAccount(target)) {
      return { ok: false, error: 'The Support Team account cannot be blocked from here.' };
    }
  } catch (error) {
    return { ok: false, error: blockErrorMessage(error) };
  }

  try {
    if (blocked) {
      const { error } = await withNetworkTimeout<{ error: AdminUpdateError | null }>(
        client
          .from('user_blocks')
          .insert([{ blocker_id: adminId, blocked_id: targetId }]),
        AUTH_TIMEOUTS.lookupMs,
        'Block change',
      );
      // Pehle se row hai (23505) ya nayi ban gayi — dono mein login
      // band nahi hua, isliye jawab notSwitchedOn hi rahega.
      if (!error || error.code === '23505') {
        return { ok: false, notSwitchedOn: true, error: BLOCK_NOT_SWITCHED_ON };
      }
      return { ok: false, error: BLOCK_FAILED };
    }
    const { error } = await withNetworkTimeout<{ error: AdminUpdateError | null }>(
      client
        .from('user_blocks')
        .delete()
        .eq('blocker_id', adminId)
        .eq('blocked_id', targetId),
      AUTH_TIMEOUTS.lookupMs,
      'Block change',
    );
    return error
      ? { ok: false, error: BLOCK_FAILED }
      : { ok: false, notSwitchedOn: true, error: BLOCK_NOT_SWITCHED_ON };
  } catch (error) {
    return { ok: false, error: blockErrorMessage(error) };
  }
}

/**
 * Admin ko sirf un user ids ki list mile jinhone authenticator setup
 * kiya hai — kisi ka secret kabhi nahi. RPC live na ho to null
 * (pata nahi): tab Remove Authenticator button kisi par nahi
 * dikhega, sab par dikhne se behtar hai.
 */
export async function fetchAuthenticatorUserIds(
  adminId: string | null | undefined,
  client: any = supabase,
): Promise<Set<string> | null> {
  if (!adminId) return null;
  try {
    // Timeout pakka: ye list latke to Remove Authenticator button
    // ki jaanch hamesha adhoori rehti thi. Timeout par null hi
    // jayega (pata nahi), galat list kabhi nahi.
    const { data, error } = await withNetworkTimeout<{
      data: unknown;
      error: AdminUpdateError | null;
    }>(
      client.rpc('admin_list_authenticator_users'),
      AUTH_TIMEOUTS.lookupMs,
      'Authenticator list',
    );
    if (error || !Array.isArray(data)) return null;
    const ids = new Set<string>();
    for (const row of data) {
      const id = typeof row === 'string'
        ? row
        : (row as { user_id?: unknown; id?: unknown })?.user_id ??
          (row as { id?: unknown })?.id;
      if (typeof id === 'string' && id) ids.add(id);
    }
    return ids;
  } catch {
    return null;
  }
}

/**
 * Kya main (signed-in user) admin-blocked hoon? RPC pehle, phir
 * profiles.is_admin_blocked column. Dono na hon (migration baaki)
 * to false — login bina wajah kabhi nahi rukega.
 */
export async function fetchAdminBlockedStatus(
  userId: string | null | undefined,
  client: any = supabase,
): Promise<boolean> {
  if (!userId) return false;
  try {
    const rpc = await withNetworkTimeout<{ data: unknown; error: unknown }>(
      client.rpc('am_i_admin_blocked'),
      AUTH_TIMEOUTS.guardMs,
      'Account status check',
    );
    if (!rpc.error && typeof rpc.data === 'boolean') return rpc.data;
    if (!rpc.error && rpc.data != null) return rpc.data === true;
  } catch {
    // Column wala raasta neeche hai.
  }
  try {
    const { data, error } = await withNetworkTimeout<{ data: { is_admin_blocked?: unknown } | null; error: unknown }>(
      client.from('profiles').select('is_admin_blocked').eq('id', userId).maybeSingle(),
      AUTH_TIMEOUTS.guardMs,
      'Account status check',
    );
    if (error || !data) return false;
    return data.is_admin_blocked === true;
  } catch {
    return false;
  }
}

export const ADMIN_BLOCKED_MESSAGE =
  'Your account is blocked. Please contact the Support Team.';

/** Blocked hone par login screen par dikhne wala sandesh, device par. */
export const ADMIN_BLOCKED_NOTICE_KEY = 'admin_blocked_notice';

/** Account delete ho jaye to login screen par dikhne wala notice. */
export const ACCOUNT_NOT_FOUND_NOTICE_KEY = 'account_not_found_notice';

export interface AnnouncementEdit {
  id: string;
  title: string;
  message: string;
  receiver_type: string;
  priority: string;
}

export type UpdateAnnouncementResult =
  | { ok: true; via: 'rpc' | 'direct'; data: any }
  | { ok: false; error: string };

const ANNOUNCEMENT_FAILED = 'Announcement could not be updated right now. Please try again.';

/**
 * Announcement edit (expert/admin). RPC pehle taaki purani RLS
 * chup-chaap 0 row na de; migration baaki ho to seedha update, aur
 * wapas aayi row se pakka jaanch.
 */
/** Timeout/internet ki wajah saaf English mein, raw error kabhi nahi. */
function announcementErrorMessage(error: unknown): string {
  const message = (error instanceof Error ? error.message : '').toLowerCase();
  if (message.includes('timed out') || message.includes('timeout')) {
    return 'The update took too long. Check your internet and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'No internet connection. Check your internet and try again.';
  }
  return ANNOUNCEMENT_FAILED;
}

export async function updateAnnouncement(
  edit: AnnouncementEdit,
  client: any = supabase,
): Promise<UpdateAnnouncementResult> {
  if (!edit?.id) return { ok: false, error: ANNOUNCEMENT_FAILED };
  // Khaali title/message yahin rok do — screen ki jaanch par hi
  // bharosa nahi, warna khaali announcement save ho sakti thi.
  if (typeof edit.title !== 'string' || edit.title.trim() === '' ||
      typeof edit.message !== 'string' || edit.message.trim() === '') {
    return { ok: false, error: 'Announcement title and message cannot be empty.' };
  }
  const fields = {
    title: edit.title,
    message: edit.message,
    receiver_type: edit.receiver_type,
    priority: edit.priority,
  };
  // Wapas aayi row hi pakka saboot hai: id, title, message ke
  // saath receiver_type aur priority bhi wahi hon jo bheje the
  // (row mein woh fields aaye hon tab). Ek bhi alag ho to update
  // safal nahi maana jayega.
  const isSavedRow = (row: any): boolean => Boolean(
    row && String(row.id) === String(edit.id) &&
    row.title === fields.title && row.message === fields.message &&
    (row.receiver_type === undefined || row.receiver_type === null ||
      row.receiver_type === fields.receiver_type) &&
    (row.priority === undefined || row.priority === null ||
      row.priority === fields.priority),
  );
  try {
    const rpc = await withNetworkTimeout<{ data: any; error: AdminUpdateError | null }>(
      client.rpc('update_announcement', {
        announcement_id: edit.id,
        new_title: fields.title,
        new_message: fields.message,
        new_receiver_type: fields.receiver_type,
        new_priority: fields.priority,
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Announcement update',
    );
    if (!rpc.error) {
      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      if (isSavedRow(row)) return { ok: true, via: 'rpc', data: row };
      return { ok: false, error: ANNOUNCEMENT_FAILED };
    }
    if (!isMissingRpcError(rpc.error)) return { ok: false, error: ANNOUNCEMENT_FAILED };
  } catch (error) {
    return { ok: false, error: announcementErrorMessage(error) };
  }

  try {
    const { data, error } = await withNetworkTimeout<{ data: any; error: unknown }>(
      client
        .from('notifications')
        .update(fields)
        .eq('id', edit.id)
        .select()
        .maybeSingle(),
      AUTH_TIMEOUTS.lookupMs,
      'Announcement update',
    );
    if (!error && isSavedRow(data)) {
      return { ok: true, via: 'direct', data };
    }
    return { ok: false, error: ANNOUNCEMENT_FAILED };
  } catch (error) {
    return { ok: false, error: announcementErrorMessage(error) };
  }
}
