// Blocked users ka alag box Settings ke main page par, Logout
// button ke theek upar (Varun, 22 Dec). Pehle ye Preferences ke
// andar chhupa tha. Function wahi: naam ke saath Unblock.
import { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { Alert } from '@/lib/appAlert';

export function BlockedUsersSection({ userId }: { userId: string | null }) {
  const { blockedIds, unblock } = useBlockedUsers(userId);
  const [blockedNames, setBlockedNames] = useState<Record<string, string>>({});

  const blockedKey = [...blockedIds].sort().join(',');
  const [prevBlockedKey, setPrevBlockedKey] = useState(blockedKey);
  if (prevBlockedKey !== blockedKey) {
    setPrevBlockedKey(blockedKey);
    if (!blockedIds.size) setBlockedNames({});
  }

  useEffect(() => {
    const ids = [...blockedIds];
    if (!ids.length) return;
    let alive = true;
    void (async () => {
      const { data } = await supabase.from('public_profiles').select('id, name').in('id', ids);
      if (!alive) return;
      const names: Record<string, string> = {};
      (data ?? []).forEach((row: { id: string; name: string }) => { names[row.id] = row.name; });
      setBlockedNames(names);
    })();
    return () => { alive = false; };
  }, [blockedIds]);

  // userId der se aaye ya na aaye, box hamesha dikhe: feature
  // gayab lage to user ko lagta hai hata diya gaya.

  return (
    <View style={{
      width: '100%',
      backgroundColor: '#F7F0FE',
      borderRadius: 24,
      borderWidth: 1,
      borderColor: '#E7E0F5',
      padding: 16,
      marginTop: 26,
      marginBottom: 4,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Ionicons name="ban-outline" size={20} color="#5B4BC4" />
        <Text style={{ color: '#171233', fontSize: 16, fontWeight: '700', flex: 1, minWidth: 0 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          Blocked Users
        </Text>
      </View>
      {blockedIds.size === 0 ? (
        <Text style={{ color: '#4B4560' }}>You have not blocked anyone.</Text>
      ) : [...blockedIds].map((id) => (
        <View key={id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
          <Text style={{ color: '#171233', flex: 1, minWidth: 0 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{blockedNames[id] ?? 'Blocked user'}</Text>
          <TouchableOpacity onPress={() => {
              void unblock(id).then((ok) => {
                if (!ok) Alert.alert('Could not unblock', 'This user could not be unblocked. Please check your connection and try again.');
              }).catch(() => {
                Alert.alert('Could not unblock', 'This user could not be unblocked. Please check your connection and try again.');
              });
            }} accessibilityRole="button"
            accessibilityLabel={`Unblock ${blockedNames[id] ?? 'user'}`} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
            <Text style={{ color: '#5B4BC4', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Unblock</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
