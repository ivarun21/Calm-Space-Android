import React, { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PinBoxes from '@/components/PinBoxes';
import { Alert } from '@/lib/appAlert';
import {
  hasRecoveryPin, isValidRecoveryPin, restoreKeyPairWithPin, setRecoveryPin,
} from '@/lib/recoveryPin';
import type { Profile } from '@/types/Profile';

// Settings ka Recovery PIN option, chaaron panel mein (Student, Peer,
// Expert, Admin) shared AccountSettingsSection se aata hai. PIN private
// data ki band copy kholta hai, isliye badalne se pehle purana PIN
// sahi hona zaroori hai. PIN set na ho to yahin se set ho jata hai.
export function RecoveryPinSettings({ profile, userId }: {
  profile: Profile | null;
  userId: string | null;
}) {
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void hasRecoveryPin().then((value) => { if (alive) setHasPin(value); });
    return () => { alive = false; };
  }, [userId]);

  if (!profile || !userId) return null;
  const email = profile.email ?? '';

  const save = async () => {
    if (busy) return;
    if (!isValidRecoveryPin(newPin) || newPin !== confirmPin) {
      Alert.alert('Recovery PIN', 'Enter the same new 6-digit PIN twice.');
      return;
    }
    if (hasPin && !isValidRecoveryPin(currentPin)) {
      Alert.alert('Recovery PIN', 'Enter your current 6-digit PIN first.');
      return;
    }
    setBusy(true);
    try {
      if (hasPin) {
        const currentOk = await restoreKeyPairWithPin(userId, email, currentPin)
          .catch(() => false);
        if (!currentOk) {
          Alert.alert('Recovery PIN', 'That current PIN is not correct. Please try again.');
          return;
        }
      }
      const ok = await setRecoveryPin(userId, email, newPin).catch(() => false);
      if (!ok) {
        Alert.alert('Recovery PIN', 'The PIN could not be saved. Please check your connection and try again.');
        return;
      }
      setHasPin(true);
      setOpen(false);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      Alert.alert('Recovery PIN', 'Your recovery PIN is saved. It brings your private data back if you forget your password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginBottom: 16 }}>
      <TouchableOpacity
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityLabel="Recovery PIN"
        accessibilityState={{ expanded: open }}
        style={{
          backgroundColor: '#EFE9FB', borderRadius: 28, minHeight: 56,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
          gap: 8, paddingHorizontal: 12,
        }}
      >
        <Ionicons name="keypad-outline" size={24} color="#5B4BC4" />
        <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>Recovery PIN</Text>
      </TouchableOpacity>
      <Text style={{ color: '#4B4560', marginTop: 8, textAlign: 'center' }}>
        {hasPin === true
          ? 'Your recovery PIN is set. It brings your private data back if you forget your password.'
          : hasPin === false
            ? 'Set a 6-digit recovery PIN. It brings your private data back if you forget your password.'
            : 'Your 6-digit PIN brings your private data back if you forget your password.'}
      </Text>
      {open && (
        <View style={{ marginTop: 14 }}>
          {hasPin && (
            <PinBoxes label="Current PIN" value={currentPin} onChange={setCurrentPin} />
          )}
          <PinBoxes label="New Recovery PIN" value={newPin} onChange={setNewPin} />
          <PinBoxes label="Confirm Recovery PIN" value={confirmPin} onChange={setConfirmPin} />
          <TouchableOpacity
            onPress={() => { void save(); }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Save Recovery PIN"
            accessibilityState={{ disabled: busy, busy }}
            style={{
              backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
              alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12,
              opacity: busy ? 0.6 : 1,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>
              {busy ? 'Please wait...' : hasPin ? 'Change Recovery PIN' : 'Set Recovery PIN'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
