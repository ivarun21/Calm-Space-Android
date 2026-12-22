import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { Alert } from '@/lib/appAlert';
import { notifyNewMessage } from '@/lib/backgroundNotifications';
import { encryptForUser } from '@/lib/privateData';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { sendChatMessage } from '@/lib/sendChatMessage';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

// Buddy check-in: apna buddy chuno (jinse pehle chat hui hai),
// ek tap me aaj ka mood sirf use jata hai, encrypted message se.
// Naam ke alawa koi personal data nahi jata.
export function BuddyCheckInCard({
  latestMood,
  senderName,
  senderType,
}: {
  latestMood: { emoji: string; label: string } | null;
  senderName?: string | null;
  senderType?: string | null;
}) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [partners, setPartners] = useState<{ id: string; name: string }[]>([]);
  const [buddyId, setBuddyId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentToday, setSentToday] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    void (async () => {
      const saved = await AsyncStorage.getItem(`buddy-checkin:${userId}`).catch(() => null);
      if (live && saved) setBuddyId(saved);
      const { data } = await supabase
        .from('messages')
        .select('sender_id, receiver_id')
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(60);
      const ids: string[] = [];
      (data ?? []).forEach((row: any) => {
        const other = row.sender_id === userId ? row.receiver_id : row.sender_id;
        if (other && other !== userId && !ids.includes(other)) ids.push(other);
      });
      if (!ids.length || !live) return;
      const { data: profiles } = await fetchPublicProfilesByIds(ids.slice(0, 8));
      if (!live) return;
      setPartners(
        ids.slice(0, 8).map((id) => ({
          id,
          name: profiles.find((p) => p.id === id)?.name || 'Buddy',
        })),
      );
    })();
    return () => { live = false; };
  }, [userId]);

  if (!partners.length) return null;

  const chooseBuddy = (id: string) => {
    setBuddyId(id);
    setSentToday(false);
    if (userId) void AsyncStorage.setItem(`buddy-checkin:${userId}`, id).catch(() => undefined);
  };

  const sendCheckIn = async () => {
    if (!userId || !buddyId || sending) return;
    if (!latestMood) {
      Alert.alert('Check in first', 'Pick your mood above, then send it to your buddy.');
      return;
    }
    setSending(true);
    try {
      const text = `Buddy check-in: ${latestMood.emoji} ${latestMood.label} today. How are you feeling?`;
      const cipherText = await encryptForUser(userId, buddyId, text);
      const { outcome, data } = await sendChatMessage(
        async (payload) => {
          const { data: saved, error } = await supabase
            .from('messages').insert([payload]).select().maybeSingle();
          return { data: saved, error };
        },
        {
          senderId: userId,
          receiverId: buddyId,
          senderName,
          senderType,
          message: cipherText,
        },
      );
      if (outcome === 'failed') throw new Error('send failed');
      if (data?.id) void notifyNewMessage(buddyId, userId, data.id);
      setSentToday(true);
    } catch {
      Alert.alert('Could not send', 'Your buddy check-in could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={{
      backgroundColor: '#F7F0FE', borderRadius: 28, padding: 20, marginTop: 16,
      shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14,
      shadowOffset: { width: 0, height: 5 }, elevation: 3,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="people-outline" size={21} color="#5B4BC4" />
        <Text style={{ color: '#171233', fontSize: 17, fontWeight: '800' }}>Buddy Check-in</Text>
      </View>
      <Text style={{ color: '#4B4560', fontSize: 13, lineHeight: 19, marginTop: 6 }}>
        Pick your buddy and share today's mood with just them.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {partners.map((partner) => (
          <TouchableOpacity
            key={partner.id}
            onPress={() => chooseBuddy(partner.id)}
            accessibilityRole="button"
            accessibilityLabel={`Buddy ${partner.name}`}
            accessibilityState={{ selected: buddyId === partner.id }}
            style={{
              minHeight: 44, paddingHorizontal: 16, borderRadius: 22,
              alignItems: 'center', justifyContent: 'center',
              backgroundColor: buddyId === partner.id ? '#5B4BC4' : '#EFE9FB',
            }}>
            <Text style={{
              color: buddyId === partner.id ? '#FFFFFF' : '#5B4BC4',
              fontWeight: '700', fontSize: 14,
            }}>
              {partner.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {!!buddyId && (
        <TouchableOpacity
          onPress={() => { void sendCheckIn(); }}
          disabled={sending || sentToday}
          accessibilityRole="button"
          accessibilityLabel="Send mood to buddy"
          style={{
            minHeight: 50, borderRadius: 25, marginTop: 14,
            alignItems: 'center', justifyContent: 'center',
            backgroundColor: sentToday ? '#DDF0E2' : '#5B4BC4',
            opacity: sending ? 0.6 : 1,
          }}>
          <Text style={{
            color: sentToday ? '#1E5B3A' : '#FFFFFF', fontWeight: '800', fontSize: 15,
          }}>
            {sentToday ? 'Sent to your buddy' : sending ? 'Sending…' : "Send today's mood"}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
