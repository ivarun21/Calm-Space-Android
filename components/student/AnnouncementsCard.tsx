// Announcements from experts/admins, shown on the student home screen.
import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useAnnouncements } from '@/api/Notifications';
import { Ionicons } from '@expo/vector-icons';

export function AnnouncementsCard({ profileType }: { profileType?: string | null }) {
  const { data = [], isLoading, isError, refetch } = useAnnouncements(profileType);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data : data.slice(0, 3);

  return (
    <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: '#F7F0FE', borderRadius: 24, borderWidth: 1, borderColor: '#E7E4FB', borderLeftWidth: 4, borderLeftColor: '#8B7AC8', padding: 16, marginTop: 8, marginBottom: 16, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
      <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#171233', marginBottom: 8 }}><Ionicons name="megaphone-outline" size={16} color="#171233" /> Announcements</Text>
      {!profileType || isLoading ? (
        <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading announcements" />
      ) : isError || data.length === 0 ? (
        <View>
          <Text style={{ color: '#4B4560' }}>{isError ? 'Could not load announcements.' : 'No recent announcements.'}</Text>
          {isError && (
            <TouchableOpacity onPress={() => { void refetch(); }} accessibilityRole="button" accessibilityLabel="Retry loading announcements" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <>
          {shown.map((item) => (
            <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: '#E7E4FB', paddingVertical: 10 }}>
              <Text style={{ fontWeight: 'bold', color: '#171233' }} numberOfLines={2}>{item.title}</Text>
              <Text style={{ color: '#4B4560', marginTop: 2 }}>{item.message}</Text>
              <Text style={{ color: '#4B4560', fontSize: 12, marginTop: 4 }}>
                {/* Support-side announcements show as the team, never a person's name. */}
                {item.sender_type === 'ADMIN' ? 'Support Team' : (item.sender_name?.trim() || 'Support Team')} • {Number.isNaN(new Date(item.created_at).getTime()) ? '' : new Date(item.created_at).toLocaleDateString()}
              </Text>
            </View>
          ))}
          {data.length > 3 && (
            <TouchableOpacity onPress={() => setExpanded((v) => !v)} accessibilityRole="button" accessibilityLabel={expanded ? 'Show fewer announcements' : 'Show all announcements'} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>{expanded ? 'Show less' : `Show all (${data.length})`}</Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </View>
  );
}
