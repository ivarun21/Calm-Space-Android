import React from 'react';
import { SafeAreaView, ScrollView, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import { AdminOverview } from '@/components/admin/AdminOverview';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';

// Pending Bookings box se khulti hai: Recent bookings, Filter
// (All/Pending/Approved/Rejected/Cancelled/Complete) aur Search.
// Home par ye list nahi rahi (Varun, 29 Dec 2026).
export default function AdminBookingsScreen() {
  return (
    <SafeAreaView style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ flex: 1 }}>
        <ScreenHeader title="Bookings" icon="calendar-outline" left={<BackButton />} />
        <ScrollView style={styles.scroll} contentContainerStyle={{ paddingTop: 16, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
          <AdminOverview
            bookingsOnly
            initialStatusFilter="pending"
            onOpenSos={() => {}}
            onOpenCommunityPosts={() => {}}
            communityBadge={0}
            onOpenLearningSupport={() => {}}
          />
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  scroll: { flex: 1, padding: 16 },
});
