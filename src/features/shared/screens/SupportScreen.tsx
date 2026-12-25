import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter, useSegments, type Href } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import { Colors, Radius } from '@/constants/Colors';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { AppIcon, type AppIconName } from '@/components/AppIcon';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Bundled icon with a text fallback so a missing/failed asset never
// leaves an empty, unexplained tile.
function SupportIcon({ name, label }: { name: AppIconName; label: string }) {
  return <AppIcon name={name} size={54} />;
}

export default function SupportPage() {
  const router = useRouter();
  // Typed as string[]: generated route types can narrow segments to
  // never[] on some machines, which breaks includes() checks below.
  const segments = useSegments() as string[];
  // Shared by student, expert and admin areas. Absolute paths only:
  // a relative './emergency' resolves inside the current route group
  // (e.g. /student/(support)/emergency), which matches no route.
  // Admin has no emergency/mood-playlists routes: its SOS is the
  // student-locations screen and Learning lives under /admin, so an
  // admin must never be sent to a student route (the role guard
  // would bounce them out of the admin area).
  const area = segments.includes('admin')
    ? 'admin'
    : segments.includes('expert') ? 'expert' : 'student';
  const openAreaRoute = (route: string) => {
    if (area === 'admin') {
      const adminRoute = route === 'emergency' ? '/admin/location' : '/admin/learning';
      router.push(adminRoute as Href);
      return;
    }
    router.push(`/${area}/${route}` as Href);
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Support Shelf</Text>
        <View style={{ width: 76 }} />
      </View>
      {/* Support Content */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>

        {/* Support Tools Grid - 2x2 Layout */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', width: '100%', marginTop: 10, paddingHorizontal: 16 }}>
          <TouchableOpacity style={styles.supportButton} onPress={() => { void openExternalUrl('https://sgtuniversity.knimbus.com/user#/').then((opened) => { if (!opened) Alert.alert('Could not open E Library', 'Please check your connection and try again.'); }); }} accessibilityRole="button" accessibilityLabel="E Library">
            <SupportIcon name="library" label="E Library" />
            <Text style={[styles.supportButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>E Library</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('emergency')} accessibilityRole="button" accessibilityLabel="SOS">
            <SupportIcon name="sos" label="SOS" />
            <Text style={[styles.supportButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SOS</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', width: '100%', marginTop: 10, paddingHorizontal: 16 }}>
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('learning')} accessibilityRole="button" accessibilityLabel="Learning Support">
            <SupportIcon name="learning" label="Learning Support" />
            <Text style={[styles.supportButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Learning Support</Text>
          </TouchableOpacity>
          {area !== 'admin' && (
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('mood-playlists')} accessibilityRole="button" accessibilityLabel="Mood Playlist">
            <SupportIcon name="playlist" label="Mood Playlist" />
            <Text style={[styles.supportButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mood Playlist</Text>
          </TouchableOpacity>
          )}
        </View>
        {/* Signed-in students/experts can send a help message from
            the shelf too, not only from Settings. Admin area keeps
            its own help handling (separate change). */}
        {area !== 'admin' && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', width: '100%', marginTop: 10, paddingHorizontal: 16 }}>
          <TouchableOpacity style={styles.supportButton} onPress={() => router.push('/help' as Href)} accessibilityRole="button" accessibilityLabel="Help">
            <SupportIcon name="help" label="Help" />
            <Text style={[styles.supportButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Help</Text>
          </TouchableOpacity>
        </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    backgroundColor: '#F7F0FE',
    borderBottomLeftRadius: Radius.pill,
    borderBottomRightRadius: Radius.pill,
    margin: 10,
    marginTop: 30,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    borderWidth: 1,
    borderColor: '#E7E4FB',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 24,
    marginRight: 15,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  backButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#171233',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  subtitle: {
    color: '#4B4560',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 30,
  },
  supportGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  supportButton: {
    flex: 1,
    maxWidth: 220,
    minHeight: 88,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    marginHorizontal: 10,
    marginVertical: 8,
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#E7E4FB',
    padding: 12,
  },
  supportButtonIcon: {
    width: 44,
    height: 44,
    marginBottom: 8,
  },
  supportButtonFallback: {
    fontSize: 28,
    marginBottom: 8,
    textAlign: 'center',
  },
  supportButtonText: {
    color: '#171233',
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 4,
  },
  infoSection: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginTop: 20,
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  infoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 10,
    textAlign: 'center',
  },
  infoText: {
    fontSize: 14,
    color: '#4B4560',
    lineHeight: 22,
  },
});
