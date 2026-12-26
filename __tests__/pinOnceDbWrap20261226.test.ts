import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) =>
  readFileSync(join(process.cwd(), path), 'utf8');

// Varun (26 Dec 2026): PIN ek hi baar poochhe. Forget ke
// baad PIN verify hote hi naye password wali band key
// database mein apne aap save ho jaye, jisse har baar
// PIN na poochhe — dusre phone par bhi nahi.
describe('PIN once, new password key saved in database', () => {
  const priv = read('lib/privateData.ts');
  const gate = read('components/RecoveryPinGate.tsx');
  const sql = read('supabase/migrations/20261226_password_key_wrap.sql');

  it('band copy database mein save hoti hai, fail ho to pending retry', () => {
    expect(priv).toContain("supabase.rpc('set_password_key_wrap'");
    expect(priv).toContain('calm.passwordWrapPendingSave.');
    expect(priv).toContain('runPendingPasswordWrapSave(userId)');
    expect(priv).toContain('resumePendingPasswordWrapSave');
  });

  it('login par band copy database se khulti hai, PIN nahi aata', () => {
    expect(priv).toContain("supabase.rpc('get_password_key_wrap')");
    expect(priv).toContain('openWrappedSecret(data, passwordPair, published)');
    expect(gate).toContain('void resumePendingPasswordWrapSave(userId)');
  });

  it('band copy save fail ho tab bhi PIN page wapas nahi aata', () => {
    const bind = priv.slice(priv.indexOf('bindRestoredKeyToPassword'));
    expect(bind).toContain('pinBindPendingKey(userId)');
    expect(bind).toContain('setKeyRecoveryNeeded(userId, false)');
  });

  it('database mein band copy sirf apne account ko milti hai', () => {
    expect(sql).toContain('password_key_wrap text');
    expect(sql).toContain('where id = auth.uid()');
    expect(sql).toContain(
      'revoke all on function public.get_password_key_wrap() from public, anon',
    );
    expect(sql).toContain("'password_key_wrap'");
  });

  // 26 Dec 2026: live SQL isliye fail hua kyunki
  // public.user_keys table hi nahi thi. Migration khud
  // table banayegi, koi pehle wali file nahi chahiye.
  it('migration khud user_keys table banati hai', () => {
    expect(sql).toContain('create table if not exists public.user_keys');
    expect(sql).toContain('user_id uuid primary key');
    expect(sql).toContain('references auth.users (id) on delete cascade');
    expect(sql).toContain(
      'alter table public.user_keys enable row level security',
    );
    expect(sql).toContain(
      'revoke all on table public.user_keys from public, anon, authenticated',
    );
  });

  it('band copy user_keys mein upsert hoti hai, profiles row na ho tab bhi', () => {
    expect(sql).toContain('insert into public.user_keys');
    expect(sql).toContain('on conflict (user_id) do update');
    expect(sql).toContain('where user_id = auth.uid()');
  });
});
