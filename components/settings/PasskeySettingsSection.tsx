// Settings section: passkey status. Same section for student, expert
// and admin. While the platform pieces are missing (see lib/passkey.ts)
// this explains the status plainly instead of showing a broken button.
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
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<PasskeyListItem[]>([]);
  const available = isPasskeyAvailable();

  const refresh = useCallback(async () => {
    if (available) setItems(await listPasskeys());
  }, [available]);

  useEffect(() => {
    if (!available) return;
    let alive = true;
    void (async () => {
      const passkeys = await listPasskeys();
      if (alive) setItems(passkeys);
    })();
    return () => { alive = false; };
  }, [available]);

  const beginRegister = async () => {
    setBusy(true);
    try {
      const result = await registerPasskey();
      Alert.alert(
        result.ok ? 'Passkey added' : 'Passkey',
        result.ok
          ? 'Now sign in with fingerprint or face.'
          : result.error,
      );
      await refresh();
    } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 8 }}>
      {/* Testing marker (Varun, 25 Dec 2026): Passkey word wapas
          laaya hai taaki toggle ON wale phone par update aaya ya
          nahi, Settings dekhkar pakka pata chale. Toggle OFF wale
          phone par ye word nahi aana chahiye. */}
      <Text style={{ color: '#171233', fontSize: 17, fontWeight: '700', marginBottom: 12 }}>
        Passkey
      </Text>
      {available ? (
        <Text style={{ color: '#4B4560', marginBottom: 12, lineHeight: 20 }}>
          Sign in with fingerprint or face. No password needed.
        </Text>
      ) : null}
      {available ? items.map((item) => (
        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
          <Text style={{ color: '#171233', flex: 1 }}>{item.friendlyName}</Text>
          <TouchableOpacity disabled={busy} accessibilityRole="button"
            accessibilityLabel={`Remove ${item.friendlyName}`}
            onPress={() => {
              void (async () => {
                setBusy(true);
                try {
                  const result = await deletePasskey(item.id);
                  if (!result.ok) Alert.alert('Passkey', result.error);
                  await refresh();
                } finally { setBusy(false); }
              })();
            }}>
            <Text style={{ color: '#B3261E', fontWeight: '700' }}>Remove</Text>
          </TouchableOpacity>
        </View>
      )) : null}
      {available ? (
        <TouchableOpacity style={buttonStyle} disabled={busy}
          onPress={() => void beginRegister()}
          accessibilityRole="button" accessibilityLabel="Add a passkey">
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
            {busy ? 'Please wait...' : 'Add a passkey'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
