import React, { useEffect, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Alert } from '@/lib/appAlert';
import { supabase } from '@/lib/supabase';
import {
  hasRecoveryPin,
  isValidRecoveryPin,
  setRecoveryPin,
} from '@/lib/recoveryPin';

// Optional 6-digit recovery PIN. With it, a password reset does not
// lose older encrypted journal entries and private messages.
export function RecoveryPinSettings({ userId }: { userId: string | null }) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [alreadySet, setAlreadySet] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void hasRecoveryPin().then((value) => {
      if (alive) setAlreadySet(value);
    });
    return () => { alive = false; };
  }, [userId]);

  const save = async () => {
    if (!userId || busy) return;
    if (!isValidRecoveryPin(pin) || pin !== confirmPin) {
      Alert.alert('Recovery PIN', 'Enter the same 6-digit PIN twice.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email ?? '';
      const ok = email ? await setRecoveryPin(userId, email, pin) : false;
      if (!ok) {
        Alert.alert('Recovery PIN', 'The PIN could not be saved. Please sign in again and retry.');
        return;
      }
      setAlreadySet(true);
      setPin('');
      setConfirmPin('');
      Alert.alert('Recovery PIN saved', 'Keep this PIN safe. It can open your private data after a password reset.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={{ color: '#171233', fontWeight: '700', fontSize: 16, marginBottom: 6 }}>
        Recovery PIN
      </Text>
      <Text style={{ color: '#4B4560', marginBottom: 10, lineHeight: 20 }}>
        {alreadySet
          ? 'A recovery PIN is set. You can change it below.'
          : 'Set a 6-digit PIN so a forgotten password does not lock your older encrypted journal entries and private messages. Forgot the PIN too? Sign out, use Forgot Password, then Forgot PIN with an email code and your details. Your private data comes back and nothing is deleted.'}
      </Text>
      <TextInput
        style={{
          borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28,
          paddingHorizontal: 16, minHeight: 56, color: '#171233',
          backgroundColor: '#F7F0FE', marginBottom: 10,
        }}
        placeholder="6-digit PIN"
        placeholderTextColor="#8A84A3"
        value={pin}
        onChangeText={setPin}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        accessibilityLabel="Recovery PIN"
      />
      <TextInput
        style={{
          borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28,
          paddingHorizontal: 16, minHeight: 56, color: '#171233',
          backgroundColor: '#F7F0FE', marginBottom: 10,
        }}
        placeholder="Confirm PIN"
        placeholderTextColor="#8A84A3"
        value={confirmPin}
        onChangeText={setConfirmPin}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        accessibilityLabel="Confirm Recovery PIN"
      />
      <TouchableOpacity
        onPress={() => { void save(); }}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Save Recovery PIN"
        style={{
          backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
          alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>
          {busy ? 'Saving...' : 'Save Recovery PIN'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
