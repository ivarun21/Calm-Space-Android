// Deletion gate: export first, then password re-auth + typed DELETE.
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { deletionGateReady } from '@/lib/accountSettings';
import { reauthFailureMessage } from '@/lib/accountDeletion';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

interface Props {
  visible: boolean;
  email: string | null | undefined;
  onClose: () => void;
  onExport: () => Promise<void>;
  onConfirmed: () => void;
}

export function DeleteAccountGate({ visible, email, onClose, onExport, onConfirmed }: Props) {
  const keyboardInset = useKeyboardComposerInset();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  // No email means the password cannot be re-verified: the button must
  // stay disabled (with the message below), not look ready and do nothing.
  const ready = deletionGateReady(typed, password) && password.trim().length > 0 && !!email && !busy && !exporting;

  const clearAndClose = () => {
    // While a delete/export is running, Cancel (and the Android
    // back button via onRequestClose) must not close the gate: the
    // operation would keep going behind a closed dialog.
    if (busy || exporting) return;
    setTyped(''); setPassword('');
    onClose();
  };

  // Also clear if the parent closes the gate some other way, so a typed
  // DELETE/password never survives into the next time it opens.
  if (!visible && (typed || password)) { setTyped(''); setPassword(''); }

  const exportFirst = async () => {
    if (exporting || busy) return;
    setExporting(true);
    try {
      await onExport();
    } catch {
      Alert.alert('Export failed', 'Your data could not be exported. Please try again before deleting.');
    } finally { setExporting(false); }
  };

  const confirm = async () => {
    if (!ready || !email) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { Alert.alert('Password not verified', reauthFailureMessage(error.code)); return; }
      setTyped(''); setPassword('');
      onClose();
      onConfirmed();
    } catch {
      Alert.alert('Password not verified', 'Your password could not be verified. Please check your connection and try again.');
    } finally { setBusy(false); }
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="none" onRequestClose={clearAndClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(23, 18, 51, 0.55)', padding: 16, paddingBottom: 16 + keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ backgroundColor: '#F7F0FE', borderRadius: 28, padding: 20, width: '100%', maxWidth: 420, maxHeight: '90%' }}>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#B3261E', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete account & data?</Text>
          <Text style={{ color: '#4B4560', marginBottom: 14 }}>
            This permanently deletes your account and associated data. Export your data first if you want a copy.
          </Text>
          <TouchableOpacity onPress={() => { void exportFirst(); }} disabled={exporting || busy}
            accessibilityRole="button" accessibilityLabel="Export my data before deleting"
            accessibilityState={{ disabled: exporting || busy, busy: exporting }}
            style={{ borderWidth: 2, borderColor: '#5B4BC4', borderRadius: 28, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 14, opacity: exporting || busy ? 0.6 : 1 }}>
            <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>{exporting ? 'Exporting...' : 'Export my data first'}</Text>
          </TouchableOpacity>
          {!email && (
            <Text style={{ color: '#B3261E', marginBottom: 14 }}>
              We could not find the email for this account, so your password cannot be verified here. Log out and back in, then try deleting again.
            </Text>
          )}
          <TextInput value={password} onChangeText={setPassword} secureTextEntry maxLength={INPUT_LIMITS.existingPassword}
            placeholder="Your password" placeholderTextColor={'#8A84A3'} accessibilityLabel="Account password"
            style={{ borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 24, paddingHorizontal: 12, minHeight: 48, color: '#171233', marginBottom: 10 }} />
          <TextInput value={typed} onChangeText={(t) => setTyped(t.toUpperCase().replace(/\s/g, ''))} autoCapitalize="characters" autoCorrect={false} maxLength={10}
            placeholder="Type DELETE to confirm" placeholderTextColor={'#8A84A3'} accessibilityLabel="Type DELETE to confirm"
            style={{ borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 24, paddingHorizontal: 12, minHeight: 48, color: '#171233', marginBottom: 14 }} />
          <TouchableOpacity onPress={() => { void confirm(); }} disabled={!ready}
            accessibilityRole="button" accessibilityLabel="Delete everything" accessibilityState={{ disabled: !ready, busy }}
            style={{ backgroundColor: ready ? '#B3261E' : '#E7E4FB', borderRadius: 28, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
            <Text style={{ color: ready ? '#FFFFFF' : '#4B4560', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete everything</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={clearAndClose} disabled={busy || exporting}
            accessibilityRole="button" accessibilityLabel="Cancel deletion"
            accessibilityState={{ disabled: busy || exporting }}
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: busy || exporting ? 0.5 : 1 }}>
            <Text style={{ color: '#5B4BC4', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
