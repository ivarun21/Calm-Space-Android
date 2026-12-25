import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { AutoRetry } from '@/components/AutoRetry';

// Moderation > Phone Updates (Varun, 25 Dec 2026).
// Jo bhi login kare, us phone ka naam, IP address, phone ka
// code aur kaunsa account login hai — list yahan dikhti hai.
// Dusra section: jo user abhi online hain (pichhle 3 minute
// me heartbeat aaya ho). Ye jaankari sirf Support Team ko
// dikhti hai, aam user ko code kahin nahi dikhta.

type PhoneDevice = {
  device_code: string;
  device_name: string | null;
  ip_address: string | null;
  user_name: string | null;
  user_email: string | null;
  user_type: string | null;
  first_seen_at: string;
  last_seen_at: string;
};

const ONLINE_WITHIN_MS = 3 * 60 * 1000;

function isOnline(device: PhoneDevice, now: number): boolean {
  return now - new Date(device.last_seen_at).getTime() < ONLINE_WITHIN_MS;
}

function lastSeenText(device: PhoneDevice, now: number): string {
  const diffMs = now - new Date(device.last_seen_at).getTime();
  if (diffMs < ONLINE_WITHIN_MS) return 'Online now';
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Last seen ${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days} day${days === 1 ? '' : 's'} ago`;
}

function PhoneCard({ device, now }: { device: PhoneDevice; now: number }) {
  const online = isOnline(device, now);
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Ionicons name="phone-portrait-outline" size={22} color="#5B4BC4" />
        <Text style={styles.phoneName} numberOfLines={1}>
          {device.device_name || 'Phone'}
        </Text>
        <View style={[styles.dot, online ? styles.dotOnline : styles.dotOffline]} />
        <Text style={styles.onlineText}>{lastSeenText(device, now)}</Text>
      </View>
      <Text style={styles.line}>Code: {device.device_code}</Text>
      <Text style={styles.line}>IP: {device.ip_address || '—'}</Text>
      <Text style={styles.line} numberOfLines={1}>
        Account: {device.user_name || '—'}
        {device.user_type ? ` (${device.user_type})` : ''}
      </Text>
      {device.user_email ? (
        <Text style={styles.line} numberOfLines={1}>{device.user_email}</Text>
      ) : null}
    </View>
  );
}

export function PhoneUpdates() {
  const [devices, setDevices] = useState<PhoneDevice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const { data, error } = await supabase.rpc('admin_phone_devices');
      if (error) throw error;
      setDevices(Array.isArray(data) ? (data as PhoneDevice[]) : []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      loadingRef.current = false;
      setLoaded(true);
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    void load();
    // Online list taaza rahe: har 30 second me dobara dekho.
    const timer = setInterval(() => { void load(); }, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const online = devices.filter((d) => isOnline(d, now));

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }}
      keyboardShouldPersistTaps="handled">
      <View style={styles.headingRow}>
        <Text style={styles.heading}>Online Now ({online.length})</Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => { void load(); }}
          accessibilityRole="button"
          accessibilityLabel="Refresh phone list"
          style={styles.refreshBtn}>
          <Ionicons name="refresh-outline" size={20} color="#2E6BD8" />
        </TouchableOpacity>
      </View>
      {!loaded ? null : failed ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>Phone list could not be loaded.</Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </View>
      ) : online.length === 0 ? (
        <Text style={styles.emptyText}>No one is online right now.</Text>
      ) : (
        online.map((device) => (
          <PhoneCard key={`online-${device.device_code}`} device={device} now={now} />
        ))
      )}

      <Text style={styles.heading}>All Phones ({devices.length})</Text>
      {loaded && !failed && devices.length === 0 ? (
        <Text style={styles.emptyText}>
          No phone yet. As soon as someone logs in, their phone will show here.
        </Text>
      ) : (
        devices.map((device) => (
          <PhoneCard key={device.device_code} device={device} now={now} />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 19, fontWeight: '800', color: '#171233', marginTop: 14, marginBottom: 6 },
  refreshBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 20, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: '#E4DCF7',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  phoneName: { flex: 1, fontSize: 16, fontWeight: '800', color: '#171233' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotOnline: { backgroundColor: '#1E9E57' },
  dotOffline: { backgroundColor: '#B9B2CC' },
  onlineText: { fontSize: 12, fontWeight: '700', color: '#4B4560' },
  line: { fontSize: 14, color: '#171233', marginTop: 2 },
  emptyText: { fontSize: 14, color: '#4B4560', marginBottom: 8 },
  errorBox: { backgroundColor: '#FDECEC', borderRadius: 16, padding: 14, marginBottom: 10 },
  errorText: { fontSize: 14, color: '#171233', marginBottom: 6 },
});
