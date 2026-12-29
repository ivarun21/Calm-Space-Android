import { topSafePadding } from '@/lib/topSafePadding';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { LinearGradient } from 'expo-linear-gradient';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import {
  isAuthorizedLocationViewer,
  isValidLocationCoordinates,
  isConfirmedLocationDeactivation,
  isConfirmedLocationDeletion,
  type LocationViewerRole,
  normalizeStudentLocation,
  type NormalizedStudentLocation,
} from '@/lib/adminLocationSafety';
import { Alert } from '@/lib/appAlert';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { applyActiveSosFilter } from '@/lib/sosCount';

type StudentLocation = NormalizedStudentLocation;

type LocationsLoad =
  | { kind: 'noop' }
  | { kind: 'stale' }
  | { kind: 'ok'; viewerId: string; requestSeq: number; rows: StudentLocation[];
      regularCount: number; wanted: number }
  | { kind: 'error'; viewerId: string; requestSeq: number; hadCache: boolean }
  | { kind: 'failed'; viewerId: string; requestSeq: number; hadCache: boolean };

// Emergency locations first, then newest first. Emergency rows
// always load in full so an old SOS can never hide behind newer
// rows; the rest arrive a page at a time.
const LOCATION_PAGE_SIZE = 50;
const LOCATION_SELECT = 'id, student_reg, student_name, latitude, longitude, address, shared_at, is_emergency, status';
const sortLocations = (rows: StudentLocation[]): StudentLocation[] =>
  [...rows]
    .sort((a, b) =>
      Number(Boolean(b.is_emergency)) - Number(Boolean(a.is_emergency)) ||
      String(b.shared_at).localeCompare(String(a.shared_at)));


// Keep the existing back-button offset, but grow it past taller status bars/notches.

export default function AdminLocation() {
  return <AdminLocationContent />;
}

// Moderation ke Location tab mein bhi yahi list chalti hai
// (embedded): wahan apna header/tab bar nahi, sirf list. Expert
// Support mein bhi bilkul yahi UI/action hai (viewerRole EXPERT);
// Student/Peer is screen se location kabhi nahi dekh sakte.
export function AdminLocationContent({
  embedded = false,
  viewerRole = 'ADMIN',
}: {
  embedded?: boolean;
  viewerRole?: LocationViewerRole;
}) {
  const { session } = useAuth();
  const { data: viewerProfile, isLoading: profileLoading } = useProfile(session?.user.id);
  const adminId = isAuthorizedLocationViewer(session?.user.id, viewerProfile, viewerRole)
    ? session!.user.id
    : null;
  const cacheKey = viewerRole === 'EXPERT' ? 'expert-locations' : 'admin-locations';
  const activeAdminId = useRef<string | null>(null);
  const inactiveRequests = useRef(new Set<string>());
  const deleteRequests = useRef(new Set<string>());
  // Fetch sequence + realtime changes seen while a fetch is running:
  // a slow fetch must neither overwrite a newer fetch nor drop a
  // realtime SOS that arrived after the fetch started (or resurrect
  // one that was marked inactive in the meantime).
  const fetchSeq = useRef(0);
  const realtimeChanges = useRef(new Map<string, { row: StudentLocation | null; at: number }>());
  const [studentLocations, setStudentLocations] = useState<StudentLocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [inactiveInFlightIds, setInactiveInFlightIds] = useState<Set<string>>(new Set());
  const [deleteInFlightIds, setDeleteInFlightIds] = useState<Set<string>>(new Set());
  const [hasMoreLocations, setHasMoreLocations] = useState(false);
  const [loadingMoreLocations, setLoadingMoreLocations] = useState(false);
  const regularLoaded = useRef(0);
  const loadingMoreRef = useRef(false);

  // Client-side gating avoids cross-account cached data. Live RLS must
  // independently restrict location access to authorized Expert/Admin accounts.
  const fetchStudentLocationsData = useCallback(async (viewerId: string): Promise<LocationsLoad> => {
    if (activeAdminId.current !== viewerId) return { kind: 'noop' };
    const requestSeq = ++fetchSeq.current;
    const startedAt = Date.now();
    const isCurrent = () =>
      activeAdminId.current === viewerId && fetchSeq.current === requestSeq;
    try {
      const cached = peekScreenCache<StudentLocation[]>(viewerId, cacheKey);
      const wanted = Math.max(LOCATION_PAGE_SIZE, regularLoaded.current);
      // Emergency aur aam location ek saath: pehle emergency khatm
      // hone ke baad aam shuru hoti thi, SOS screen dugni der mein
      // taiyaar hoti thi.
      const loadEmergency = async () => {
        const rows: unknown[] = [];
        for (let from = 0; ; from += 500) {
          // Emergency list wahi active SOS definition jo badge
          // aur Overview ginte hain (lib/sosCount).
          const { data, error } = await applyActiveSosFilter(supabase
            .from('student_locations').select(LOCATION_SELECT))
            .order('shared_at', { ascending: false }).range(from, from + 499);
          if (error) return { rows, error };
          rows.push(...(data ?? []));
          if (!data || data.length < 500) break;
        }
        return { rows, error: null };
      };
      const [emergency, regular] = await Promise.all([
        loadEmergency(),
        supabase
          .from('student_locations').select(LOCATION_SELECT)
          .eq('status', 'active').eq('is_emergency', false)
          .order('shared_at', { ascending: false }).range(0, wanted - 1),
      ]);
      const emergencyRows = emergency.rows;
      const { data: regularData, error: regularError } = emergency.error
        ? { data: null, error: emergency.error }
        : regular;
      const data = [...emergencyRows, ...(regularData ?? [])];
      const error = regularError;
      if (!isCurrent()) return { kind: 'stale' };
      if (error) {
        return { kind: 'error', viewerId, requestSeq, hadCache: Boolean(cached) };
      } else {
        const fetched = (data ?? [])
          .map(normalizeStudentLocation)
          .filter((row): row is StudentLocation => row?.status === 'active');
        // Merge realtime changes that landed after this fetch
        // started on top of the fetched snapshot.
        const merged = new Map(fetched.map((row) => [row.id, row]));
        realtimeChanges.current.forEach((change, id) => {
          if (change.at < startedAt) return;
          if (change.row) merged.set(id, change.row);
          else merged.delete(id);
        });
        const rows = sortLocations([...merged.values()]);
        return {
          kind: 'ok', viewerId, requestSeq, rows,
          regularCount: regularData?.length ?? 0, wanted,
        };
      }
    } catch {
      if (!isCurrent()) return { kind: 'stale' };
      return {
        kind: 'failed', viewerId, requestSeq,
        hadCache: Boolean(peekScreenCache(viewerId, cacheKey)),
      };
    }
  }, [cacheKey]);

  const applyStudentLocations = useCallback((result: LocationsLoad) => {
    if (result.kind === 'noop' || result.kind === 'stale') return;
    const isCurrent = () =>
      activeAdminId.current === result.viewerId && fetchSeq.current === result.requestSeq;
    if (!isCurrent()) return;
    if (result.kind === 'ok') {
      regularLoaded.current = result.regularCount;
      setHasMoreLocations(result.regularCount >= result.wanted);
      setStudentLocations(result.rows);
      saveScreenCache(result.viewerId, cacheKey, result.rows);
    } else if (!result.hadCache) {
      setStudentLocations([]);
      Alert.alert('Location unavailable', result.kind === 'error'
        ? 'Unable to load locations. Check your connection and try again.'
        : 'Unable to load locations. Please try again.');
    }
    setIsLoading(false);
  }, [cacheKey]);


  const [prevAdminId, setPrevAdminId] = useState<string | null | undefined>(undefined);
  if (adminId !== prevAdminId) {
    setPrevAdminId(adminId);
    setHasMoreLocations(false);
    if (!adminId) {

      setStudentLocations([]);
      setIsLoading(false);
    } else {
      const cached = peekScreenCache<StudentLocation[]>(adminId, cacheKey);
      setStudentLocations(cached ? sortLocations(cached) : []);
      setIsLoading(!cached);
    }
  }

  useEffect(() => {
    activeAdminId.current = adminId;
    inactiveRequests.current.clear();
    deleteRequests.current.clear();
    realtimeChanges.current.clear();
    regularLoaded.current = 0;
    fetchSeq.current += 1;
    if (!adminId) return;

    let active = true;
    void fetchStudentLocationsData(adminId).then(applyStudentLocations);
    const applyLocation = (rawRow: unknown) => {
      const row = normalizeStudentLocation(rawRow);
      if (!active || activeAdminId.current !== adminId || !row) return;
      realtimeChanges.current.set(row.id, {
        row: row.status === 'active' ? row : null,
        at: Date.now(),
      });
      setStudentLocations((previous) => {
        const otherLocations = previous.filter((item) => item.id !== row.id);
        const next = sortLocations(
          row.status === 'active' ? [row, ...otherLocations] : otherLocations);
        saveScreenCache(adminId, cacheKey, next);
        return next;
      });
    };
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
      .channel(uniqueChannelName('student_locations_' + viewerRole.toLowerCase() + '_' + adminId))
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'student_locations' },
        (payload) => applyLocation(payload.new))
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'student_locations' },
        (payload) => applyLocation(payload.new))
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'student_locations' },
        (payload) => {
          const deletedId = (payload.old as { id?: unknown } | null)?.id;
          if (deletedId == null) return;
          setStudentLocations((previous) => {
            const next = previous.filter((item) => String(item.id) !== String(deletedId));
            saveScreenCache(adminId, cacheKey, next);
            return next;
          });
        }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Dobara jude to beech ke SOS/location badlav pakad lo.
        if (status === 'SUBSCRIBED' && active) {
          void fetchStudentLocationsData(adminId).then(applyStudentLocations);
        }
      },
    );

    return () => {
      active = false;
      if (activeAdminId.current === adminId) activeAdminId.current = null;
      stopRealtime();
    };
  }, [adminId, cacheKey, viewerRole, fetchStudentLocationsData, applyStudentLocations]);

  const loadMoreLocations = async () => {
    if (!adminId || activeAdminId.current !== adminId || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMoreLocations(true);
    try {
      const from = regularLoaded.current;
      const { data, error } = await supabase
        .from('student_locations').select(LOCATION_SELECT)
        .eq('status', 'active').eq('is_emergency', false)
        .order('shared_at', { ascending: false })
        .range(from, from + LOCATION_PAGE_SIZE - 1);
      if (error) throw error;
      if (activeAdminId.current !== adminId) return;
      const older = (data ?? [])
        .map(normalizeStudentLocation)
        .filter((row): row is StudentLocation => row?.status === 'active');
      regularLoaded.current = from + (data?.length ?? 0);
      setHasMoreLocations((data?.length ?? 0) >= LOCATION_PAGE_SIZE);
      setStudentLocations((previous) => {
        const seen = new Set(previous.map((row) => row.id));
        const next = sortLocations([...previous, ...older.filter((row) => !seen.has(row.id))]);
        saveScreenCache(adminId, cacheKey, next);
        return next;
      });
    } catch {
      if (activeAdminId.current === adminId) {
        Alert.alert('Location unavailable', 'Older locations could not be loaded. Please try again.');
      }
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreLocations(false);
    }
  };


  const openInMaps = (latitude: number, longitude: number, name: string) => {
    if (!isValidLocationCoordinates(latitude, longitude)) {
      Alert.alert('Location unavailable', 'This exact location is not available.');
      return;
    }
    Alert.alert('Open Location', `Open ${name}'s location in maps?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open Maps',
        onPress: () => {
          const query = encodeURIComponent(`${latitude.toFixed(7)},${longitude.toFixed(7)}`);
          void openExternalUrl(`https://www.google.com/maps/search/?api=1&query=${query}`)
            .then((opened) => {
              if (!opened) Alert.alert('Maps unavailable', 'Could not open the maps app. Please try again.');
            });
        },
      },
    ]);
  };

  const markAsInactive = async (locationId: string) => {
    if (!adminId || activeAdminId.current !== adminId ||
        inactiveRequests.current.has(locationId) ||
        deleteRequests.current.has(locationId)) return;
    inactiveRequests.current.add(locationId);
    setInactiveInFlightIds(previous => new Set(previous).add(locationId));
    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (activeAdminId.current !== adminId) return;
      if (authError || identity.user?.id !== adminId) {
        Alert.alert('Access denied', 'Your session has changed. Please sign in again.');
        return;
      }
      const { data, error } = await supabase
        .from('student_locations')
        .update({ status: 'inactive' })
        .eq('id', locationId)
        .eq('status', 'active')
        .select('id, status')
        .maybeSingle();

      if (activeAdminId.current !== adminId) return;
      if (error || !isConfirmedLocationDeactivation(data, locationId)) {
        Alert.alert('Update failed', 'Location could not be marked inactive. Refresh and try again.');
        return;
      }
      realtimeChanges.current.set(locationId, { row: null, at: Date.now() });
      setStudentLocations((previous) => {
        const next = previous.filter((row) => row.id !== locationId);
        saveScreenCache(adminId, cacheKey, next);
        return next;
      });
      Alert.alert('Success', 'Location marked as inactive.');
    } catch {
      if (activeAdminId.current === adminId) {
        Alert.alert('Update failed', 'Unable to update location status. Please try again.');
      }
    } finally {
      inactiveRequests.current.delete(locationId);
      setInactiveInFlightIds(previous => {
        const next = new Set(previous);
        next.delete(locationId);
        return next;
      });
    }
  };

  const deleteLocation = async (locationId: string) => {
    if (!adminId || activeAdminId.current !== adminId ||
        deleteRequests.current.has(locationId) ||
        inactiveRequests.current.has(locationId)) return;
    deleteRequests.current.add(locationId);
    setDeleteInFlightIds(previous => new Set(previous).add(locationId));
    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (activeAdminId.current !== adminId) return;
      if (authError || identity.user?.id !== adminId) {
        Alert.alert('Access denied', 'Your session has changed. Please sign in again.');
        return;
      }
      const { data, error } = await supabase
        .from('student_locations')
        .delete()
        .eq('id', locationId)
        .select('id')
        .maybeSingle();

      if (activeAdminId.current !== adminId) return;
      if (error || !isConfirmedLocationDeletion(data, locationId)) {
        Alert.alert('Delete failed', 'Location could not be deleted. Refresh and try again.');
        return;
      }
      realtimeChanges.current.set(locationId, { row: null, at: Date.now() });
      setStudentLocations((previous) => {
        const next = previous.filter((row) => row.id !== locationId);
        saveScreenCache(adminId, cacheKey, next);
        return next;
      });
      Alert.alert('Success', 'Location deleted.');
    } catch {
      if (activeAdminId.current === adminId) {
        Alert.alert('Delete failed', 'Unable to delete location. Please try again.');
      }
    } finally {
      deleteRequests.current.delete(locationId);
      setDeleteInFlightIds(previous => {
        const next = new Set(previous);
        next.delete(locationId);
        return next;
      });
    }
  };

  if (!adminId) {
    if (embedded) {
      return session?.user.id && profileLoading
        ? null
        : <Text style={{ color: '#171233', textAlign: 'center', fontSize: 16, marginTop: 40 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Support Team access required.</Text>;
    }
    return (
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ flex: 1, padding: 24, justifyContent: 'center' }}>
        {session?.user.id && profileLoading
          ? null
          : <Text style={{ color: '#171233', textAlign: 'center', fontSize: 16 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Support Team access required.</Text>}
      </LinearGradient>
    );
  }

  const body = (
    <>
      <ScreenHeader
        compact={embedded}
        title="Student Locations"
        icon="location-outline"
        subtitle="Live location sharing from students"
        topPadding={embedded ? 12 : undefined}
        style={{ marginHorizontal: embedded ? -16 : -24, marginTop: embedded ? 0 : -24, marginBottom: 16 }}
      />

      {/* Location Count */}
      <View style={{ backgroundColor: '#F7F0FE', padding: 14, borderRadius: 24, marginBottom: 16, width: '100%', maxWidth: 720, alignSelf: 'center', shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3 }}>
        <Text style={{ color: '#171233', fontSize: 16, fontWeight: '800', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          Active Locations: {studentLocations.length}
        </Text>
        <Text style={{ color: '#171233', fontSize: 13, textAlign: 'center', marginTop: 4 }}>
          Emergency locations are shown first.
        </Text>
      </View>

      {/* Student Locations List */}
      <ScrollView
        style={{ flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' }}
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE }}
      >
        {isLoading ? (
          null
        ) : studentLocations.length > 0 ? (
          studentLocations.map((location, index) => (
            <View key={`location-${location.id}-${index}`} style={{
              backgroundColor: '#F7F0FE',
              padding: 16,
              borderRadius: 26,
              marginBottom: 12,
              borderLeftWidth: 4,
              borderLeftColor: location.is_emergency ? '#9D174D' : '#5B4BC4',
              elevation: 3,
              shadowColor: '#8B7AC8',
              shadowOffset: { width: 0, height: 5 },
              shadowOpacity: 0.12,
              shadowRadius: 14,
            }}>
              {/* Header */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: '#171233', marginBottom: 4 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {location.student_name}
                  </Text>
                  <Text style={{ fontSize: 14, color: '#4B4560' }}>
                    ID: {location.student_reg}
                  </Text>
                </View>
                {location.is_emergency && (
                  <View style={{ backgroundColor: '#FBDCE6', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginLeft: 8 }}>
                    <Text style={{ color: '#9D174D', fontSize: 12, fontWeight: '800' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>EMERGENCY</Text>
                  </View>
                )}
              </View>

              {/* Location Details */}
              <View style={{ backgroundColor: '#EFE9FB', padding: 14, borderRadius: 18, marginBottom: 12 }}>
                <Text style={{ fontSize: 14, color: '#4B4560', marginBottom: 4 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>EXACT LOCATION</Text>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#171233', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
                  {isValidLocationCoordinates(location.latitude, location.longitude)
                    ? `${location.latitude.toFixed(7)}, ${location.longitude.toFixed(7)}`
                    : 'Unavailable'}
                </Text>

                {!!location.address && (
                  <>
                    <Text style={{ fontSize: 14, color: '#4B4560', marginBottom: 4 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>ADDRESS</Text>
                    <Text style={{ fontSize: 14, color: '#171233', marginBottom: 8 }}>
                      {location.address}
                    </Text>
                  </>
                )}

                <Text style={{ fontSize: 14, color: '#4B4560', marginBottom: 4 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SHARED AT</Text>
                <Text style={{ fontSize: 14, color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {formatDateTime(location.shared_at)}
                </Text>
              </View>

              {/* Action Buttons */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <TouchableOpacity activeOpacity={0.85}
                  style={{
                    backgroundColor: '#2E6BD8',
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 999,
                    flex: 1,
                    minWidth: 140,
                    minHeight: 44,
                    justifyContent: 'center'
                  }}
                  onPress={() => openInMaps(location.latitude, location.longitude, location.student_name)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${location.student_name}'s location in maps`}
                >
                  <Text style={{ color: 'white', fontSize: 14, fontWeight: 'bold', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    <Ionicons name="map-outline" size={15} color="#FFFFFF" /> Open Maps
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity activeOpacity={0.85}
                  style={{
                    backgroundColor: '#FBDCE6',
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 999,
                    flex: 1,
                    minWidth: 140,
                    minHeight: 44,
                    justifyContent: 'center',
                    opacity: inactiveInFlightIds.has(location.id) || deleteInFlightIds.has(location.id) ? 0.6 : 1
                  }}
                  onPress={() => Alert.alert(
                    'Mark location inactive?',
                    `${location.student_name}'s shared location will be removed from the active list.`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Mark Inactive', style: 'destructive', onPress: () => { void markAsInactive(location.id); } },
                    ],
                  )}
                  disabled={inactiveInFlightIds.has(location.id) || deleteInFlightIds.has(location.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${location.student_name}'s location inactive`}
                  accessibilityState={{ disabled: inactiveInFlightIds.has(location.id) || deleteInFlightIds.has(location.id), busy: inactiveInFlightIds.has(location.id) }}
                >
                  <Text style={{ color: '#9D174D', fontSize: 14, fontWeight: 'bold', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {inactiveInFlightIds.has(location.id) ? 'Marking...' : <><Ionicons name="close-circle-outline" size={15} color="#C2436B" /> Mark Inactive</>}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity activeOpacity={0.85}
                  style={{
                    backgroundColor: '#9D174D',
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 999,
                    flexBasis: '100%',
                    minHeight: 44,
                    justifyContent: 'center',
                    opacity: deleteInFlightIds.has(location.id) || inactiveInFlightIds.has(location.id) ? 0.6 : 1
                  }}
                  onPress={() => Alert.alert(
                    'Delete location?',
                    `${location.student_name}'s shared location will be permanently deleted.`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => { void deleteLocation(location.id); } },
                    ],
                  )}
                  disabled={deleteInFlightIds.has(location.id) || inactiveInFlightIds.has(location.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${location.student_name}'s location`}
                  accessibilityState={{ disabled: deleteInFlightIds.has(location.id) || inactiveInFlightIds.has(location.id), busy: deleteInFlightIds.has(location.id) }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: 'bold', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {deleteInFlightIds.has(location.id) ? 'Deleting...' : <><Ionicons name="trash-outline" size={15} color="#FFFFFF" /> Delete</>}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        ) : (
          <View style={{ backgroundColor: '#F7F0FE', padding: 20, borderRadius: 24, alignItems: 'center' }}>
            <Text style={{ fontSize: 18, color: '#171233', fontWeight: '800', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              <Ionicons name="location-outline" size={18} color="#171233" /> No Active Locations
            </Text>
            <Text style={{ fontSize: 14, color: '#4B4560', textAlign: 'center' }}>
              Student locations will appear here when they share their location from the student app.
            </Text>
          </View>
        )}
        {hasMoreLocations && !isLoading ? (
          <TouchableOpacity activeOpacity={0.85}
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: '#5B4BC4', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}
            onPress={() => { void loadMoreLocations(); }} disabled={loadingMoreLocations}
            accessibilityRole="button" accessibilityLabel="Load older locations"
            accessibilityState={{ disabled: loadingMoreLocations, busy: loadingMoreLocations }}>
            {loadingMoreLocations
              ? <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Loading...</Text>
              : <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load older locations</Text>}
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </>
  );

  if (embedded) {
    return <View style={{ flex: 1, paddingHorizontal: 16 }}>{body}</View>;
  }
  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ flex: 1, padding: 24 }}>
      {body}
    </LinearGradient>
  );
}
