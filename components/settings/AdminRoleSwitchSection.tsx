// Sirf Calm Space Admin account ko dikhta hai, har panel mein.
// Admin account Student/Peer/Expert bana ho tab bhi yahi option
// use wapas Admin banata hai, isliye pehchan profile email ke
// saath login (auth) email se bhi hoti hai: profile email kisi
// panel mein na aaye to bhi option gayab nahi hoga.
import { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Alert } from '@/lib/appAlert';
import { supabase } from '@/lib/supabase';
import {
  isAdminAccountEmail, panelRouteForRole, switchAdminAccountRole,
  type SwitchableRole,
} from '@/lib/adminRoleSwitch';
import type { Profile } from '@/types/Profile';

const labelStyle = { color: '#171233', fontWeight: '600' as const, marginBottom: 6 };

export function AdminRoleSwitchSection(
  { profile, userId }: { profile: Profile | null; userId: string | null },
) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [authEmail, setAuthEmail] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (alive) setAuthEmail(data.session?.user.email ?? null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  const isAdminAccount = isAdminAccountEmail(profile?.email)
    || isAdminAccountEmail(authEmail);
  if (!userId || !isAdminAccount) return null;

  const currentType = String(profile?.type ?? '').toUpperCase();

  // Apna poora View: fragment ke tukde alignItems:center wale
  // parent mein shrink hokar dusre content par overlap karte the.
  return (
  <View style={{ width: '100%', alignSelf: 'stretch', marginTop: 16 }}>
    <Text style={labelStyle}>Switch my role</Text>
    <Text style={{ color: '#4B4560', marginBottom: 10 }}>
      Only this admin account can switch its own role to check another panel, and switch back to Admin any time.
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16 }}>
      {(['ADMIN', 'EXPERT', 'PEER', 'STUDENT'] as SwitchableRole[]).map((role) => {
        const current = currentType === role;
        return (
          <TouchableOpacity key={role} disabled={busy || current}
            onPress={() => Alert.alert('Switch role', `Switch this account to ${role}?`, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Switch', onPress: () => { void (async () => {
                setBusy(true);
                const result = await switchAdminAccountRole(role);
                setBusy(false);
                if (!result.ok) { Alert.alert('Role not changed', result.error ?? 'Please try again.'); return; }
                // Purana profile cache naye panel mein purana
                // role na dikhaye; guard ko switch function pehle
                // hi naya type bata chuka hai.
                await queryClient.invalidateQueries({ queryKey: ['profile', userId] });
                router.replace(panelRouteForRole(role) as never);
              })(); } },
            ])}
            accessibilityRole="button" accessibilityLabel={`Switch my role to ${role}`}
            accessibilityState={{ selected: current }}
            style={{ borderWidth: 2, borderColor: '#5B4BC4', borderRadius: 999, minHeight: 48,
              paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
              marginRight: 8, marginBottom: 8,
              backgroundColor: current ? '#5B4BC4' : '#FFFFFF' }}>
            <Text style={{ color: current ? '#FFFFFF' : '#5B4BC4', fontWeight: 'bold' }}>
              {role === 'ADMIN' ? 'Support Team' : role === 'EXPERT' ? 'Expert' : role === 'PEER' ? 'Peer' : 'Student'}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  </View>);
}
