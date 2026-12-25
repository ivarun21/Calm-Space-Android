import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { DataCleanupSection } from '@/components/admin/DataCleanupSection';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Data Cleanup ka apna page: App Settings ke Data Cleanup button se khulta hai.
export default function AdminDataCleanup() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const adminId = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile, session?.user.email)
    ? session!.user.id : null;

  if (!adminId) {
    return (
      <View style={[styles.container, { justifyContent: 'center', padding: 24 }]}>
        <Text style={{ textAlign: 'center', color: '#171233' }}>
          {session?.user.id && checkingAdmin ? '' : 'Support Team access required.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient
        colors={['#E7E4FB', '#FBDCE6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color="#171233" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Ionicons name="trash-outline" size={28} color="#5B4BC4" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>Data Cleanup</Text>
          </View>
          <View style={{ width: 44 }} />
        </View>
      </LinearGradient>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.section}>
          <DataCleanupSection />
        </View>
        <View style={{ height: GLASS_TAB_BAR_SPACE }} />
      </ScrollView>

      <PanelTabBar panel="admin" active="settings" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0E7FA' },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  headerContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitleContainer: {
    flex: 1, minWidth: 0, justifyContent: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8,
  },
  headerTitle: { flexShrink: 1, fontSize: 28, fontWeight: 'bold', color: '#171233' },
  content: { flex: 1 },
  section: { paddingHorizontal: 20, marginTop: 24 },
});
