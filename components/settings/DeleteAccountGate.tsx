// Deletion gate: export first, then password re-auth + typed DELETE.
import React, { useState } from 'react';
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { deletionGateReady } from '@/lib/accountSettings';
import { reauthFailureMessage } from '@/lib/accountDeletion';
import { Alert } from '@/lib/appAlert';

interface Props {
  visible: boolean;
  email: string | null | undefined;
  onClose: () => void;
  onExport: () => Promise<void>;
  onConfirmed: () => void;
}

export function DeleteAccountGate({ visible, email, onClose, onExport, onConfirmed }: Props) {
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = deletionGateReady(typed, password) && !busy;

  const confirm = async () => {
    if (!ready || !email) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { Alert.alert('Password not verified', reauthFailureMessage(error.code)); return; }
      setTyped(''); setPassword('');
      onClose();
      onConfirmed();
    } finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay, padding: 16 }}>
        <View style={{ backgroundColor: Colors.white, borderRadius: 20, padding: 20, width: '100%', maxWidth: 420 }}>
          <Text style={{ fontSize: 18, fontWeight: 'bold', color: Colors.error, marginBottom: 8 }}>Delete account & data?</Text>
          <Text style={{ color: Colors.textSecondary, marginBottom: 14 }}>
            This permanently deletes your account and associated data. Export your data first if you want a copy.
          </Text>
          <TouchableOpacity onPress={() => { void onExport(); }} accessibilityRole="button" accessibilityLabel="Export my data before deleting"
            style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Export my data first</Text>
          </TouchableOpacity>
          <TextInput value={password} onChangeText={setPassword} secureTextEntry maxLength={72}
            placeholder="Your password" placeholderTextColor={Colors.textLight} accessibilityLabel="Account password"
            style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: Colors.text, marginBottom: 10 }} />
          <TextInput value={typed} onChangeText={setTyped} autoCapitalize="characters" maxLength={10}
            placeholder="Type DELETE to confirm" placeholderTextColor={Colors.textLight} accessibilityLabel="Type DELETE to confirm"
            style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: Colors.text, marginBottom: 14 }} />
          <TouchableOpacity onPress={() => { void confirm(); }} disabled={!ready}
            accessibilityRole="button" accessibilityLabel="Delete everything" accessibilityState={{ disabled: !ready, busy }}
            style={{ backgroundColor: ready ? Colors.error : Colors.buttonDisabled, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
            <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Delete everything</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel deletion"
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
