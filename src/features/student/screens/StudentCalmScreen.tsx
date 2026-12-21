import React, { useState } from 'react';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { View, Text, ScrollView, TouchableOpacity, Image, StyleSheet, StatusBar } from 'react-native';
import { AppIcon } from '@/components/AppIcon';
import { useRouter } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile, useGetProfileList } from '@/api/Profile';
import { useSessionHistory } from '@/hooks/student/useSessionHistory';
import { useStudentBooking } from '@/hooks/student/useStudentBooking';
import { SessionHistoryItem } from '@/components/student/SessionHistoryItem';
import { BookingModal } from '@/components/student/modals/BookingModal';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function StudentCalm() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile, isLoading: profileLoading, isError: profileError, refetch: refetchProfile } = useProfile(session?.user.id);
  const { data: experts, isLoading: loadingExperts, isError: expertsError, refetch: refetchExperts } = useGetProfileList("EXPERT");
  const { data: peers, isLoading: loadingPeers, isError: peersError, refetch: refetchPeers } = useGetProfileList("PEER");

  const { sessionHistory, loadingHistory, historyError, refreshHistory, deleteSession } = useSessionHistory(profile?.id);
  const { loadingSlots, availableSlots, loadSlots, bookSession } = useStudentBooking(profile);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [psychologistModal, setPsychologistModal] = useState(false);
  const [peerModal, setPeerModal] = useState(false);

  const handleDeleteSession = (id: string) => {
    if (deletingId) return;
    Alert.alert(
      'Delete Session',
      'This session will be cancelled and removed from your history. The slot will be freed.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setDeletingId(id);
            void deleteSession(id)
              .then((ok) => {
                if (!ok) {
                  Alert.alert('Not deleted', 'This session could not be removed. Please try again.');
                }
              })
              .finally(() => setDeletingId(null));
          },
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Student Support</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Support Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Professional Support</Text>
          <Text style={styles.cardSubtitle}>Connect with health professionals</Text>
          <View style={styles.row}>
            <SupportButton
              label="Connect with Psychologist"
              onPress={() => setPsychologistModal(true)}
            />
            <SupportButton
              label="Connect with Peer Listener"
              onPress={() => setPeerModal(true)}
            />
          </View>
        </View>

        {/* History Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Session History</Text>
          <Text style={styles.cardSubtitle}>Your booked sessions</Text>
          {(profileError || (!profileLoading && session?.user.id)) && !profile ? (
            <>
              <Text style={styles.infoText}>Your account could not be loaded, so your sessions cannot be shown yet.</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => { void refetchProfile(); }}
                accessibilityRole="button" accessibilityLabel="Retry loading your account">
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </>
          ) : loadingHistory || profileLoading || !profile ? (
            <Text style={styles.infoText}>Loading...</Text>
          ) : historyError && sessionHistory.length === 0 ? (
            <>
              <Text style={styles.infoText}>Your sessions could not be loaded. Please check your connection and try again.</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => { void refreshHistory(); }}
                accessibilityRole="button" accessibilityLabel="Retry loading session history">
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </>
          ) : sessionHistory.length === 0 ? (
            <Text style={styles.infoText}>No sessions yet.</Text>
          ) : (
            <>
              {historyError && (
                <>
                  <Text style={styles.infoText}>Your sessions could not be refreshed. Showing the last loaded list.</Text>
                  <TouchableOpacity style={styles.retryBtn} onPress={() => { void refreshHistory(); }}
                    accessibilityRole="button" accessibilityLabel="Retry loading session history">
                    <Text style={styles.retryText}>Retry</Text>
                  </TouchableOpacity>
                </>
              )}
              {sessionHistory.map(session => (
                <SessionHistoryItem
                  key={session.id}
                  session={session}
                  onDelete={handleDeleteSession}
                  deleting={deletingId === session.id}
                />
              ))}
            </>
          )}
        </View>
      </ScrollView>

      <BookingModal
        visible={psychologistModal}
        type="EXPERT"
        experts={experts || []}
        loadingExperts={loadingExperts}
        directoryError={expertsError}
        onRetryDirectory={() => { void refetchExperts(); }}
        onClose={() => setPsychologistModal(false)}
        onBook={bookSession}
        loadSlots={loadSlots}
        availableSlots={availableSlots}
        loadingSlots={loadingSlots}
      />

      <BookingModal
        visible={peerModal}
        type="PEER"
        experts={peers || []}
        loadingExperts={loadingPeers}
        directoryError={peersError}
        onRetryDirectory={() => { void refetchPeers(); }}
        onClose={() => setPeerModal(false)}
        onBook={bookSession}
        loadSlots={loadSlots}
        availableSlots={availableSlots}
        loadingSlots={loadingSlots}
      />
    </View>
  );
}

const SupportButton = ({ label, onPress }: { label: string, onPress: () => void }) => (
  <TouchableOpacity style={styles.supportBtn} onPress={onPress}>
    <AppIcon name="connect" size={44} />
    <Text style={styles.supportLabel} numberOfLines={3}>{label}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  container: { flex: 1,  },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: HEADER_TOP_PADDING, paddingBottom: 15, paddingHorizontal: 20 },
  backButton: { backgroundColor: '#F7F0FE', borderRadius: 24, padding: 8, elevation: 3, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  backButtonText: { color: '#5B4BC4', fontWeight: 'bold' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, marginRight: 44, fontWeight: '800', color: '#171233' },
  scrollContent: { paddingBottom: 40 },
  card: { backgroundColor: '#F7F0FE', borderRadius: 26, padding: 24, marginHorizontal: 20, marginBottom: 20, elevation: 4, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  cardTitle: { fontSize: 22, fontWeight: '800', color: '#171233', textAlign: 'center' },
  cardSubtitle: { fontSize: 16, color: '#4B4560', textAlign: 'center', marginBottom: 20, fontStyle: 'italic' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  supportBtn: { width: '48%', minHeight: 118, paddingVertical: 14, paddingHorizontal: 8, borderRadius: 24, justifyContent: 'center', alignItems: 'center', backgroundColor: '#EFE9FB' },
  supportIcon: { width: 50, height: 50, marginBottom: 8, resizeMode: 'contain' },
  supportLabel: { color: '#171233', fontSize: 13, fontWeight: '800', textAlign: 'center', lineHeight: 18 },
  infoText: { textAlign: 'center', color: '#4B4560', marginTop: 10 },
  retryBtn: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 28, borderRadius: 24, backgroundColor: '#5B4BC4', marginTop: 14, marginBottom: 6 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 }
});
