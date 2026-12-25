import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '@/lib/appAlert';
import { useAuth } from '@/providers/AuthProvider';
import { AutoRetry } from '@/components/AutoRetry';
import { verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import {
  CLEANUP_CATEGORIES, fetchCleanupCount, runDataCleanup,
  type CleanupCategory, type CleanupCategoryKey,
} from '@/lib/adminDataCleanup';

// Plain timeout so a slow connection cannot leave counts loading
// or a delete button stuck on "Deleting..." forever.
const withTimeout = <T,>(request: PromiseLike<T>, ms = 20000): Promise<T> =>
  Promise.race([
    Promise.resolve(request),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

/**
 * Admin data cleanup: old operational rows with counts, one confirm
 * dialog per delete. Private user content (messages, journal, mood,
 * gratitude, booking reasons) is never listed or deleted here.
 */
// null = admin check ya counts verify nahi hue.
const fetchCounts = async (
  adminId: string,
): Promise<Partial<Record<CleanupCategoryKey, number | null>> | null> => {
  try {
    if (!await withTimeout(verifyActiveAdminAccount(adminId))) return null;
    const entries = await withTimeout(Promise.all(
      CLEANUP_CATEGORIES.map(async (category) =>
        [category.key, await fetchCleanupCount(category)] as const),
    ));
    return Object.fromEntries(entries);
  } catch {
    return null;
  }
};

export function DataCleanupSection() {
  const { session } = useAuth();
  const adminId = session?.user.id ?? null;
  const [counts, setCounts] = useState<
    Partial<Record<CleanupCategoryKey, number | null>>
  >({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<CleanupCategoryKey | null>(null);
  // True when the admin check or the counts could not be verified:
  // show an error with Retry instead of live delete buttons.
  const [verifyFailed, setVerifyFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const applyCounts = useCallback(
    (result: Partial<Record<CleanupCategoryKey, number | null>> | null) => {
      if (result) {
        setVerifyFailed(false);
        setCounts(result);
      } else {
        setVerifyFailed(true);
        setCounts({});
      }
    }, []);

  const loadCounts = useCallback(async () => {
    if (!adminId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const result = await fetchCounts(adminId);
    if (mounted.current) {
      applyCounts(result);
      setLoading(false);
    }
  }, [adminId, applyCounts]);

  // Naya admin account aaye to purane counts ke upar spinner:
  // pehle wala load bhi turant loading dikhata tha.
  const [prevAdminId, setPrevAdminId] = useState(adminId);
  if (prevAdminId !== adminId) {
    setPrevAdminId(adminId);
    if (adminId) setLoading(true);
  }
  const showLoading = loading && !!adminId;

  useEffect(() => {
    if (!adminId) return;
    let alive = true;
    void (async () => {
      const result = await fetchCounts(adminId);
      if (alive && mounted.current) {
        applyCounts(result);
        setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [adminId, applyCounts]);

  const confirmCleanup = (category: CleanupCategory) => {
    if (!adminId || busyKey) return;
    const count = counts[category.key];
    if (count == null) {
      Alert.alert('Count unavailable',
        'The count for this could not be loaded, so delete is switched off. Tap Refresh and try again.');
      return;
    }
    if (count === 0) {
      Alert.alert('Nothing to delete', `There are no ${category.title.toLowerCase()} to clean up right now.`);
      return;
    }
    const countText = `${count} row${count === 1 ? '' : 's'} will be deleted.`;
    Alert.alert(
      `Delete ${category.title.toLowerCase()}?`,
      `${category.description}\n\n${countText} This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyKey(category.key);
              try {
                if (!await withTimeout(verifyActiveAdminAccount(adminId))) {
                  Alert.alert('Delete failed', 'Your sign-in could not be checked. Nothing was deleted.');
                  return;
                }
                const result = await withTimeout(
                  runDataCleanup(category, count), 30000);
                if (!result.ok) {
                  Alert.alert('Delete failed', result.error);
                } else {
                  Alert.alert(
                    'Done',
                    `${result.deletedCount} old row${result.deletedCount === 1 ? '' : 's'} deleted.`,
                  );
                }
                await loadCounts();
              } catch {
                Alert.alert('Delete failed',
                  'This took too long or the connection failed. Tap Refresh to check the counts before trying again.');
              } finally {
                if (mounted.current) setBusyKey(null);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <View>
      <View style={styles.titleRow}>
        <Ionicons name="trash-outline" size={24} color="#5B4BC4" />
        <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Data Cleanup</Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => void loadCounts()}
          disabled={showLoading || Boolean(busyKey)}
          accessibilityRole="button"
          accessibilityLabel="Refresh cleanup counts"
          accessibilityState={{ disabled: showLoading || Boolean(busyKey), busy: showLoading }}
          style={styles.refreshBtn}
        >
          <Text style={[styles.refreshText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Refresh</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.note}>
        Delete old data so the app stays fast however much it grows.
        Private data — messages, journal, mood, gratitude and booking
        reasons — is never shown or deleted here.
      </Text>
      {showLoading ? (
        null
      ) : verifyFailed ? (
        <View style={styles.errorCard}>
          <Text style={[styles.cardTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cleanup could not be checked</Text>
          <Text style={styles.cardText}>
            Your admin sign-in or the counts could not be checked, so
            delete is switched off. Check your connection and try again.
          </Text>
          <AutoRetry onRetry={() => void loadCounts()} />
        </View>
      ) : CLEANUP_CATEGORIES.map((category) => {
        const count = counts[category.key];
        const busy = busyKey === category.key;
        return (
          <View key={category.key} style={styles.card}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              <Text style={[styles.cardTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{category.title}</Text>
              <Text style={[styles.cardText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{category.description}</Text>
              <Text style={[styles.countText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {count == null
                  ? 'Count unavailable'
                  : `${count} row${count === 1 ? '' : 's'} older than ${category.olderThanDays} days`}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              style={[styles.deleteBtn,
                (busy || Boolean(busyKey) || count === 0 || count == null)
                  && { opacity: 0.5 }]}
              disabled={busy || Boolean(busyKey) || count === 0 || count == null}
              onPress={() => confirmCleanup(category)}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${category.title.toLowerCase()}`}
              accessibilityState={{
                disabled: busy || Boolean(busyKey) || count === 0 || count == null,
                busy,
              }}
            >
              <Text style={[styles.deleteText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{busy ? 'Deleting...' : 'Delete'}</Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: '#171233' },
  refreshBtn: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14,
    borderRadius: 999, backgroundColor: '#EFE9FB',
  },
  refreshText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 13 },
  note: { color: '#4B4560', fontSize: 13, lineHeight: 18, marginBottom: 12 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#F7F0FE',
    borderRadius: 20, borderWidth: 1, borderColor: '#D9CFF5',
    padding: 14, marginBottom: 10,
  },
  cardTitle: { color: '#171233', fontWeight: '800', fontSize: 15 },
  cardText: { color: '#4B4560', fontSize: 13, lineHeight: 18, marginTop: 3 },
  countText: { color: '#5B4BC4', fontSize: 13, fontWeight: '700', marginTop: 6 },
  deleteBtn: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 18,
    borderRadius: 999, backgroundColor: '#FBDCE6',
  },
  deleteText: { color: '#9D174D', fontWeight: 'bold', fontSize: 14 },
  errorCard: {
    backgroundColor: '#FDEBD7', borderRadius: 20, borderWidth: 1,
    borderColor: '#F2C894', padding: 14, marginBottom: 10,
  },
  retryBtn: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#2E6BD8', borderRadius: 999, marginTop: 12,
  },
  retryText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },
});
