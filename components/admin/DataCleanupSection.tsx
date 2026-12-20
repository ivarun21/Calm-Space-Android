import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '@/lib/appAlert';
import { useAuth } from '@/providers/AuthProvider';
import { verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import {
  CLEANUP_CATEGORIES, fetchCleanupCount, runDataCleanup,
  type CleanupCategory, type CleanupCategoryKey,
} from '@/lib/adminDataCleanup';

/**
 * Admin data cleanup: old operational rows with counts, one confirm
 * dialog per delete. Private user content (messages, journal, mood,
 * gratitude, booking reasons) is never listed or deleted here.
 */
export function DataCleanupSection() {
  const { session } = useAuth();
  const adminId = session?.user.id ?? null;
  const [counts, setCounts] = useState<
    Partial<Record<CleanupCategoryKey, number | null>>
  >({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<CleanupCategoryKey | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadCounts = useCallback(async () => {
    if (!adminId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (!await verifyActiveAdminAccount(adminId)) return;
      const entries = await Promise.all(
        CLEANUP_CATEGORIES.map(async (category) =>
          [category.key, await fetchCleanupCount(category)] as const),
      );
      if (mounted.current) setCounts(Object.fromEntries(entries));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [adminId]);

  useEffect(() => { void loadCounts(); }, [loadCounts]);

  const confirmCleanup = (category: CleanupCategory) => {
    if (!adminId || busyKey) return;
    const count = counts[category.key];
    if (count === 0) {
      Alert.alert('Nothing to delete', `There are no ${category.title.toLowerCase()} to clean up right now.`);
      return;
    }
    const countText = count == null
      ? 'The exact count could not be loaded.'
      : `${count} row${count === 1 ? '' : 's'} will be deleted.`;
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
                if (!await verifyActiveAdminAccount(adminId)) {
                  Alert.alert('Delete failed', 'Admin session could not be verified. Nothing was deleted.');
                  return;
                }
                const result = await runDataCleanup(category, count ?? null);
                if (!result.ok) {
                  Alert.alert('Delete failed', result.error);
                } else {
                  Alert.alert(
                    'Done',
                    `${result.deletedCount} old row${result.deletedCount === 1 ? '' : 's'} deleted.`,
                  );
                }
                await loadCounts();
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
        <Text style={styles.title} numberOfLines={1}>Data Cleanup</Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => void loadCounts()}
          disabled={loading || Boolean(busyKey)}
          accessibilityRole="button"
          accessibilityLabel="Refresh cleanup counts"
          style={styles.refreshBtn}
        >
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.note}>
        Delete old data so the database stays fast however much it grows.
        Private data — messages, journal, mood, gratitude and booking
        reasons — is never shown or deleted here.
      </Text>
      {loading ? (
        <ActivityIndicator color="#5B4BC4" accessibilityLabel="Loading cleanup counts" />
      ) : CLEANUP_CATEGORIES.map((category) => {
        const count = counts[category.key];
        const busy = busyKey === category.key;
        return (
          <View key={category.key} style={styles.card}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              <Text style={styles.cardTitle}>{category.title}</Text>
              <Text style={styles.cardText}>{category.description}</Text>
              <Text style={styles.countText}>
                {count == null
                  ? 'Count unavailable'
                  : `${count} row${count === 1 ? '' : 's'} older than ${category.olderThanDays} days`}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              style={[styles.deleteBtn, (busy || count === 0) && { opacity: 0.5 }]}
              disabled={busy || Boolean(busyKey) || count === 0}
              onPress={() => confirmCleanup(category)}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${category.title.toLowerCase()}`}
              accessibilityState={{ disabled: busy || count === 0, busy }}
            >
              <Text style={styles.deleteText}>{busy ? 'Deleting...' : 'Delete'}</Text>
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
});
