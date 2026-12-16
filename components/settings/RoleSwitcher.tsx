// Profile role: Student / Peer Listener / Expert khud badal sakte
// hain. Admin yahan se kabhi nahi banta (database bhi rokta hai).
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { Alert } from '@/lib/appAlert';
import { friendlyErrorMessage } from '@/lib/userError';

export const SELF_ROLES = [
  { type: 'STUDENT', label: 'Student' },
  { type: 'PEER', label: 'Peer Listener' },
  { type: 'EXPERT', label: 'Expert' },
] as const;

export type SelfRole = (typeof SELF_ROLES)[number]['type'];

export function isSelfRole(type?: string | null): type is SelfRole {
  return SELF_ROLES.some((r) => r.type === type);
}

export function RoleSwitcher({
  userId,
  currentType,
}: {
  userId: string | null;
  currentType?: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!userId || !isSelfRole(currentType)) return null;

  const changeRole = (role: SelfRole, label: string) => {
    if (role === currentType || busy) return;
    Alert.alert(
      'Change role?',
      `Your profile will become ${label}. Your chats, journal and bookings stay with your account.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Change',
          onPress: async () => {
            setBusy(true);
            const { error } = await supabase
              .from('profiles')
              .update({ type: role })
              .eq('id', userId);
            setBusy(false);
            if (error) {
              Alert.alert(
                'Role not changed',
                friendlyErrorMessage(error, 'Your role could not be changed. Please try again.'),
              );
              return;
            }
            Alert.alert('Role changed', `You are now a ${label}.`, [
              { text: 'OK', onPress: () => router.replace('/') },
            ]);
          },
        },
      ],
    );
  };

  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={{ color: Colors.text, fontWeight: '600', marginBottom: 6 }}>
        Profile role
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {SELF_ROLES.map((role) => {
          const active = role.type === currentType;
          return (
            <TouchableOpacity
              key={role.type}
              disabled={busy || active}
              onPress={() => changeRole(role.type, role.label)}
              accessibilityRole="button"
              accessibilityLabel={`Become ${role.label}`}
              accessibilityState={{ selected: active, disabled: busy || active }}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: Colors.border,
                backgroundColor: active ? Colors.buttonPrimary : Colors.white,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 6,
              }}
            >
              <Text
                style={{
                  color: active ? Colors.white : Colors.text,
                  fontWeight: '600',
                  textAlign: 'center',
                }}
              >
                {role.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
