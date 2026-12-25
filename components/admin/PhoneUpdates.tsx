import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { AutoRetry } from '@/components/AutoRetry';
import {
  getPhoneCode,
  installedAppVersion,
  registerPhoneDevice,
} from '@/lib/phoneDevice';

// Moderation > Phone Updates (Varun, 25 Dec 2026).
// Jo bhi login kare, us phone ka model naam, IP address,
// phone ka code aur kaunsa account login hai — list yahan
// dikhti hai. Dusra section: jo user abhi online hain
// (pichhle 3 minute me heartbeat aaya ho). Ye jaankari sirf
// Support Team ko dikhti hai, aam user ko code kahin nahi
// dikhta.
//
// Ek hi list hai, Online/All alag section nahi: har phone
// par status dikhta hai — Online now, Last seen, ya Logged
// out. Jo phone ek baar list me aa gaya woh kabhi nahi
// hatta; logout par sirf account hat-ta hai.
//
// Har device par Toggle ON/OFF: ON wale phone ko hi naya
// update milega, OFF wale ko nahi. Upar search hai — model
// (Samsung, iPhone 13 Pro) ya account naam se dhoondho,
// taaki same model ke kai phone me mismatch na ho. "Update
// All" dabane par us samay ka update sabke liye khul jata
// hai; agli nayi push phir sirf ON wale phone ko jayegi.

type PhoneDevice = {
  // device_code null matlab ye user abhi updated version
  // wale phone se login nahi hua; phir bhi list me dikhta hai.
  device_code: string | null;
  device_name: string | null;
  device_model: string | null;
  ip_address: string | null;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  user_type: string | null;
  registration_number: number | null;
  updates_enabled: boolean | null;
  ota_blocked?: boolean | null;
  app_version: string | null;
  app_version_name?: string | null;
  app_version_code?: number | string | null;
  update_id: string | null;
  runtime_version: string | null;
  last_login_at: string | null;
  is_logged_in: boolean | null;
  logged_out_at: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
};

let cachedDevices: PhoneDevice[] = [];
const ONLINE_WITHIN_MS = 3 * 60 * 1000;
const MANIFEST_URL =
  'https://ivarun21.github.io/Calm-Space-Android/manifest.json';

function isOnline(device: PhoneDevice, now: number): boolean {
  if (!device.last_seen_at || device.is_logged_in === false) return false;
  return now - new Date(device.last_seen_at).getTime() < ONLINE_WITHIN_MS;
}

function dateTimeText(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

function lastSeenText(device: PhoneDevice, now: number): string {
  if (device.is_logged_in === false) return 'Logged out';
  if (!device.last_seen_at) return 'Offline';
  const diffMs = now - new Date(device.last_seen_at).getTime();
  if (diffMs < ONLINE_WITHIN_MS) return 'Online now';
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Last seen ${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days} day${days === 1 ? '' : 's'} ago`;
}

function matchesSearch(device: PhoneDevice, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  // Logout ke baad account ki detail search me bhi na aaye.
  const loggedOut = device.is_logged_in === false;
  const haystack = [
    device.device_model,
    device.device_name,
    loggedOut ? null : device.user_name,
    loggedOut ? null : device.user_email,
    loggedOut ? null : device.user_type,
    device.device_code,
    device.ip_address,
    !loggedOut && device.registration_number != null
      ? String(device.registration_number)
      : null,
    device.app_version,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}

// Toggle ki asal haalat: jo set hai wahi dikhe. Admin phone
// ko zabardasti ON mat dikhao, warna ek click me OFF hota hi
// nahi, switch wapas ON par aa jata hai (Varun, 25 Dec 2026).
function updatesEnabled(device: PhoneDevice): boolean {
  if (typeof device.updates_enabled === 'boolean') {
    return device.updates_enabled;
  }
  if (typeof device.ota_blocked === 'boolean') {
    return !device.ota_blocked;
  }
  return false;
}

// Version me phone par installed app ka version: latest
// download hai to latest, purana hai to purana.
function versionText(device: PhoneDevice, ownCode: string | null): string {
  if (device.app_version) return device.app_version;
  if (device.app_version_name) {
    return device.app_version_code != null
      ? `${device.app_version_name} (${device.app_version_code})`
      : device.app_version_name;
  }
  if (ownCode && device.device_code === ownCode) {
    return installedAppVersion() || '—';
  }
  return '—';
}

function PhoneCard({
  device,
  now,
  latestUpdateId,
  ownCode,
  onToggle,
}: {
  device: PhoneDevice;
  now: number;
  latestUpdateId: string | null;
  ownCode: string | null;
  onToggle: (device: PhoneDevice, enabled: boolean) => void;
}) {
  const online = isOnline(device, now);
  const enabled = updatesEnabled(device);
  const hasPhone = Boolean(device.device_code);
  // Updated version auto-detect: chalu update hi latest hai
  // to "Latest update", warna purana update chal raha hai.
  const isLatest = Boolean(
    latestUpdateId && device.update_id === latestUpdateId,
  );
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Ionicons name="phone-portrait-outline" size={22} color="#5B4BC4" />
        <Text style={styles.phoneName}>
          {device.device_model ||
            device.device_name ||
            (device.is_logged_in === false ? 'Phone' : device.user_name) ||
            'Phone'}
        </Text>
      </View>
      <View style={styles.statusRow}>
        <View style={[styles.dot, online ? styles.dotOnline : styles.dotOffline]} />
        <Text style={styles.onlineText}>{lastSeenText(device, now)}</Text>
      </View>
      {device.device_name && device.device_name !== device.device_model ? (
        <Text style={styles.line} numberOfLines={1}>
          Phone: {device.device_name}
        </Text>
      ) : null}
      <Text style={styles.line} numberOfLines={1}>
        {device.is_logged_in === false
          ? 'Account: Logged out'
          : `Account: ${device.user_name || '—'}${device.user_type ? ` (${device.user_type})` : ''}`}
      </Text>
      {device.is_logged_in !== false && device.user_email ? (
        <Text style={styles.line} numberOfLines={1}>{device.user_email}</Text>
      ) : null}
      {device.is_logged_in !== false && device.registration_number != null ? (
        <Text style={styles.line}>
          Registration: {device.registration_number}
        </Text>
      ) : null}
      <>
          <Text style={styles.line}>
            Version: {versionText(device, ownCode)}
            {isLatest
              ? ' · Latest update'
              : device.update_id
                ? ' · Old update'
                : ''}
          </Text>
          <Text style={styles.line}>
            Last login: {dateTimeText(device.last_login_at || device.last_seen_at)}
          </Text>
          <Text style={styles.line}>Code: {device.device_code}</Text>
          <Text style={styles.line}>IP: {device.ip_address || '—'}</Text>
      </>
      {hasPhone ? (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onToggle(device, !enabled)}
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled }}
        accessibilityLabel={`Updates for ${device.device_model || device.device_name || 'phone'}`}
        style={styles.toggleRow}>
        <Text style={styles.toggleLabel}>
          Updates {enabled ? 'ON' : 'OFF'}
        </Text>
        <View pointerEvents="none">
          <Switch
            value={enabled}
            trackColor={{ false: '#C9C2DE', true: '#5B4BC4' }}
            thumbColor="#FFFFFF"
          />
        </View>
      </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function PhoneUpdates() {
  const [devices, setDevices] = useState<PhoneDevice[]>(cachedDevices);
  const [loaded, setLoaded] = useState(cachedDevices.length > 0);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishNote, setPublishNote] = useState<string | null>(null);
  const [publishedForAll, setPublishedForAll] = useState(false);
  const [latestUpdateId, setLatestUpdateId] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const [ownCode, setOwnCode] = useState<string | null>(null);
  // Abhi-abhi click kiya toggle: refresh ki purani list use
  // wapas na palat de, isliye kuch der click wali haalat rakho.
  const pendingTogglesRef = useRef(
    new Map<string, { enabled: boolean; at: number }>(),
  );

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const rpc = supabase.rpc('admin_phone_devices');
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 8000));
      const { data, error } = await Promise.race([rpc, timeout]);
      if (error) throw error;
      const rawRows = Array.isArray(data) ? (data as PhoneDevice[]) : [];
      const rows = rawRows.map((row) => {
        if (!row.device_code) return row;
        const pending = pendingTogglesRef.current.get(row.device_code);
        if (!pending) return row;
        if (updatesEnabled(row) === pending.enabled) {
          pendingTogglesRef.current.delete(row.device_code);
          return row;
        }
        if (Date.now() - pending.at > 20_000) {
          pendingTogglesRef.current.delete(row.device_code);
          return row;
        }
        return { ...row, updates_enabled: pending.enabled, ota_blocked: !pending.enabled };
      });
      // Refresh par list kabhi 0 na ho: khaali jawab aaye aur
      // pehle data tha to purana hi rakho.
      if (rows.length > 0 || cachedDevices.length === 0) {
        cachedDevices = rows;
        setDevices(rows);
      }
      setFailed(false);
    } catch {
      if (cachedDevices.length === 0) setFailed(true);
    } finally {
      loadingRef.current = false;
      setLoaded(true);
      setNow(Date.now());
    }
  }, []);

  // Abhi wala update sabke liye khula hai ya nahi, ye dikhao.
  const loadPublishState = useCallback(async () => {
    try {
      const [manifestRes, published] = await Promise.all([
        fetch(`${MANIFEST_URL}?v=${Date.now()}`),
        supabase.rpc('admin_ota_published_id'),
      ]);
      if (!manifestRes.ok || published.error) return;
      const manifest = (await manifestRes.json()) as { id?: string };
      setLatestUpdateId(manifest.id ?? null);
      setPublishedForAll(
        Boolean(manifest.id) && manifest.id === published.data,
      );
    } catch {
      // Na mile to kuch mat dikhao, list phir bhi chalegi.
    }
  }, []);

  useEffect(() => {
    // Apna phone turant register karo, taaki Admin ka apna
    // device list me sabse pehle dikhe, heartbeat ka wait nahi.
    void getPhoneCode().then(setOwnCode).catch(() => undefined);
    void registerPhoneDevice(true).then(() => load());
    void load();
    void loadPublishState();
    const timer = setInterval(() => {
      void load();
    }, 10_000);
    return () => clearInterval(timer);
  }, [load, loadPublishState]);

  const onToggle = useCallback(
    async (device: PhoneDevice, enabled: boolean) => {
      if (!device.device_code) return;
      pendingTogglesRef.current.set(device.device_code, {
        enabled,
        at: Date.now(),
      });
      // Pehle screen par badal do, server fail ho to wapas.
      // Ek click me turant ON/OFF dikhna chahiye.
      cachedDevices = cachedDevices.map((d) =>
        d.device_code === device.device_code
          ? { ...d, updates_enabled: enabled, ota_blocked: !enabled }
          : d,
      );
      setDevices((prev) =>
        prev.map((d) =>
          d.device_code === device.device_code
            ? { ...d, updates_enabled: enabled, ota_blocked: !enabled }
            : d,
        ),
      );
      try {
        const { error } = await supabase.rpc('admin_set_phone_updates', {
          p_device_code: device.device_code,
          p_enabled: enabled,
        });
        if (error) throw error;
        setPublishNote(
          enabled
            ? 'Updates ON. New updates will reach this phone.'
            : 'Updates OFF. This phone will not get new updates.',
        );
      } catch {
        pendingTogglesRef.current.delete(device.device_code);
        cachedDevices = cachedDevices.map((d) =>
          d.device_code === device.device_code
            ? { ...d, updates_enabled: device.updates_enabled, ota_blocked: device.ota_blocked }
            : d,
        );
        setDevices((prev) =>
          prev.map((d) =>
            d.device_code === device.device_code
              ? { ...d, updates_enabled: device.updates_enabled, ota_blocked: device.ota_blocked }
              : d,
          ),
        );
        setPublishNote('Could not change. Please try again.');
      }
    },
    [],
  );

  const onUpdateAll = useCallback(async () => {
    if (publishing) return;
    setPublishing(true);
    setPublishNote(null);
    try {
      const res = await fetch(`${MANIFEST_URL}?v=${Date.now()}`);
      if (!res.ok) throw new Error('manifest');
      const manifest = (await res.json()) as { id?: string };
      if (!manifest.id) throw new Error('manifest');
      const { error } = await supabase.rpc('admin_publish_all_updates', {
        p_manifest_id: manifest.id,
      });
      if (error) throw error;
      setPublishedForAll(true);
      setPublishNote('Update All done. This update will reach every phone.');
    } catch {
      setPublishNote('Update All could not be done. Please try again.');
    } finally {
      setPublishing(false);
    }
  }, [publishing]);

  const visible = useMemo(
    () => devices.filter((d) => matchesSearch(d, query)),
    [devices, query],
  );
  const online = visible.filter((d) => isOnline(d, now));
  const searching = query.trim().length > 0;

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }}
      keyboardShouldPersistTaps="handled">
      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={20} color="#4B4560" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search model or account name"
          placeholderTextColor="#6E6785"
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {searching ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={styles.clearBtn}>
            <Ionicons name="close-circle" size={20} color="#4B4560" />
          </TouchableOpacity>
        ) : null}
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => { void onUpdateAll(); }}
        disabled={publishing}
        accessibilityRole="button"
        accessibilityLabel="Update All"
        style={[styles.updateAllBtn, publishing && styles.updateAllBusy]}>
        {publishing ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Ionicons name="cloud-upload-outline" size={20} color="#FFFFFF" />
            <Text style={styles.updateAllText}>Update All</Text>
          </>
        )}
      </TouchableOpacity>
      <Text style={styles.noteText}>
        {publishedForAll
          ? 'The current update is open for every phone.'
          : 'New updates go only to phones with Updates ON. Update All opens the current update for every phone.'}
      </Text>
      {publishNote ? <Text style={styles.noteText}>{publishNote}</Text> : null}

      <View style={styles.headingRow}>
        <Text style={styles.heading}>
          All Phones ({visible.length}) · Online {online.length}
        </Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => { void load(); }}
          accessibilityRole="button"
          accessibilityLabel="Refresh phone list"
          style={styles.refreshBtn}>
          <Ionicons name="refresh-outline" size={20} color="#2E6BD8" />
        </TouchableOpacity>
      </View>
      {loaded && failed ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>Phone list could not be loaded.</Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </View>
      ) : null}
      {loaded && !failed && visible.length === 0 ? (
        <Text style={styles.emptyText}>
          {searching
            ? 'No phone matches your search.'
            : 'No phone yet. As soon as someone logs in, their phone will show here and stay here.'}
        </Text>
      ) : (
        visible.map((device) => (
          <PhoneCard
            key={device.device_code ?? device.user_id ?? device.user_email ?? 'user'}
            device={device}
            now={now}
            latestUpdateId={latestUpdateId}
            ownCode={ownCode}
            onToggle={onToggle}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#FFFFFF', borderRadius: 16,
    borderWidth: 1, borderColor: '#E4DCF7',
    paddingHorizontal: 12, marginTop: 14, minHeight: 48,
  },
  searchInput: { flex: 1, fontSize: 15, color: '#171233', paddingVertical: 10 },
  clearBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  updateAllBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, backgroundColor: '#5B4BC4', borderRadius: 16,
    minHeight: 50, marginTop: 12,
  },
  updateAllBusy: { opacity: 0.7 },
  updateAllText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  noteText: { fontSize: 13, color: '#4B4560', marginTop: 8 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { flex: 1, fontSize: 19, fontWeight: '800', color: '#171233', marginTop: 14, marginBottom: 6 },
  refreshBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 20, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: '#E4DCF7',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  phoneName: { flex: 1, fontSize: 17, fontWeight: '800', color: '#171233' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotOnline: { backgroundColor: '#1E9E57' },
  dotOffline: { backgroundColor: '#B9B2CC' },
  onlineText: { fontSize: 12, fontWeight: '700', color: '#4B4560' },
  line: { fontSize: 14, color: '#171233', marginTop: 2 },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginTop: 10,
    borderTopWidth: 1, borderTopColor: '#EFEAFB', paddingTop: 10,
  },
  toggleLabel: { fontSize: 15, fontWeight: '800', color: '#171233' },
  emptyText: { fontSize: 14, color: '#4B4560', marginBottom: 8 },
  errorBox: { backgroundColor: '#FDECEC', borderRadius: 16, padding: 14, marginBottom: 10 },
  errorText: { fontSize: 14, color: '#171233', marginBottom: 6 },
});
