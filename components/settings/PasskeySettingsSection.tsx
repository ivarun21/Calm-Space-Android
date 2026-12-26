// Settings section: passkey status. Same section for student, expert
// and admin. While the platform pieces are missing (see lib/passkey.ts)
// the section stays hidden and renders nothing. Future feature hai,
// delete nahi karna.
import { useCallback, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  deletePasskey, isPasskeyAvailable, listPasskeys, registerPasskey,
  type PasskeyListItem,
} from '@/lib/passkey';
import { Alert } from '@/lib/appAlert';

const buttonStyle = {
  backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const,
  marginBottom: 12, paddingHorizontal: 12,
};

export function PasskeySettingsSection() {
  // Authenticator wali hi baat yahan bhi (26 Dec 2026): list
  // loading mein sirf ek Please wait button, haalat pakki hone
  // par hi passkey list + Add a passkey. Har haalat ki alag key
  // hai taaki purana label naye par overlap na kare.
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'add' | 'remove' | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [items, setItems] = useState<PasskeyListItem[]>([]);
  const available = isPasskeyAvailable();

  const refresh = useCallback(async () => {
    if (available) setItems(await listPasskeys());
  }, [available]);

  useEffect(() => {
    if (!available) {
      setLoading(false);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const passkeys = await listPasskeys();
        if (alive) setItems(passkeys);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [available]);

  const beginRegister = async () => {
    if (busy || loading) return;
    setBusy('add');
    try {
      const result = await registerPasskey();
      Alert.alert(
        result.ok ? 'Passkey added' : 'Passkey',
        result.ok
          ? 'Now sign in with fingerprint or face.'
          : result.error,
      );
      await refresh();
    } finally { setBusy(null); }
  };

  if (!available) return <View style={{ marginBottom: 8 }} />;

  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ color: '#4B4560', marginBottom: 12, lineHeight: 20 }}>
        Sign in with fingerprint or face. No password needed.
      </Text>
      {loading ? (
        <TouchableOpacity key="passkey-loading" style={buttonStyle} disabled
          accessibilityRole="button" accessibilityLabel="Please wait"
          accessibilityState={{ disabled: true, busy: true }}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Please wait...</Text>
        </TouchableOpacity>
      ) : (
        <>
          {items.map((item) => (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: '#171233', flex: 1 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{item.friendlyName}</Text>
              <TouchableOpacity key={`passkey-remove-${item.id}`} disabled={busy !== null} accessibilityRole="button"
                accessibilityLabel={`Remove ${item.friendlyName}`}
                onPress={() => {
                  void (async () => {
                    setBusy('remove');
                    setRemovingId(item.id);
                    try {
                      const result = await deletePasskey(item.id);
                      if (!result.ok) Alert.alert('Passkey', result.error);
                      await refresh();
                    } finally {
                      setBusy(null);
                      setRemovingId(null);
                    }
                  })();
                }}>
                <Text style={{ color: '#B3261E', fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {busy === 'remove' && removingId === item.id ? 'Please wait...' : 'Remove'}
                </Text>
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity key="passkey-add" style={buttonStyle} disabled={busy !== null}
            onPress={() => void beginRegister()}
            accessibilityRole="button" accessibilityLabel="Add a passkey">
            <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {busy === 'add' ? 'Please wait...' : 'Add a passkey'}
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
