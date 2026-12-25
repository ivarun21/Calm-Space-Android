import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { useRef } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { logger } from '@/lib/logger';
import { isSafeExternalUrl, openExternalUrl } from '@/lib/externalLinkSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function MoodPlaylists() {
  const router = useRouter();

  const playlists = [
    {
      id: 'happy',
      title: 'Happy Music',
      description: 'Upbeat songs to boost your mood and energy',
      color: '#E7E4FB',
      textColor: '#171233',
      icon: 'happy-outline' as const,
      url: 'https://open.spotify.com/playlist/6JBDXA9ZwgtUkDqUxYXqLG?si=pKA8acIHSgmEqXMiCGkK_Q'
    },
    {
      id: 'calming',
      title: 'Calming Music',
      description: 'Peaceful melodies for relaxation and mindfulness',
      color: '#AA90E2',
      textColor: '#171233',
      icon: 'leaf-outline' as const,
      url: 'https://open.spotify.com/playlist/68FXxPnSiuIvoBPf7PWDPK?si=MH8qZ3fDT6CgDT-bPd390Q'
    },
    {
      id: 'morning',
      title: 'Morning Playlists',
      description: 'Fresh tunes to start your day with positivity',
      color: '#C99536',
      textColor: '#171233',
      icon: 'sunny-outline' as const,
      url: 'https://open.spotify.com/playlist/2nMnQYNZcWdiWtRiij9hq4?si=nCyGyLmOTZios868K5oHJg'
    },
    {
      id: 'sleep',
      title: 'Sleep Music',
      description: 'Soothing sounds for better sleep and dreams',
      color: '#C234C3',
      textColor: '#FFFFFF',
      icon: 'moon-outline' as const,
      url: 'https://open.spotify.com/playlist/2K0YlYKMWw9i5114pkJ2B1?si=ylFex2TWSES4kbLCWg1AnA'
    },
    {
      id: 'angry',
      title: 'When I Feel Angry',
      description: 'Music to help process and release anger',
      color: '#BE324E',
      textColor: '#FFFFFF',
      icon: 'flame-outline' as const,
      url: 'https://open.spotify.com/playlist/6r2A8KNMlCF1BaRZsvDej5?si=wiGDGOu4QxykjW7vMOnlUQ'
    },
    {
      id: 'stress',
      title: 'Stress Relief Music',
      description: 'Therapeutic sounds to melt away stress',
      color: '#36C936',
      textColor: '#171233',
      icon: 'flower-outline' as const,
      url: 'https://open.spotify.com/playlist/3EXiSSiEH5Zld8N6qH94ez?si=1JQyxsqpQ-q5Tv-KLeCBXQ'
    }
  ];

  const featured = playlists.find((pl) => pl.id === 'sleep') ?? playlists[0];
  const categories = playlists.filter((pl) => pl.id !== featured.id);
  const gradients: Record<string, [string, string]> = {
    sleep: ['#1D3557', '#5B7FA6'], happy: ['#F2B25C', '#E9A5B4'], calming: ['#7FB069', '#DCE8D8'],
    morning: ['#F2B183', '#FDEBD7'], angry: ['#8E3B46', '#E9A5B4'], stress: ['#2E6BD8', '#D3E2F7'],
  };
  const openingRef = useRef(false);
  const openPlaylist = async (playlist: typeof playlists[0]) => {
    if (openingRef.current) return;
    openingRef.current = true;
    try {
      logger.debug('Opening playlist:', { title: playlist.title });

      // Check if the URL can be opened
      const canOpen = isSafeExternalUrl(playlist.url) && await Linking.canOpenURL(playlist.url);

      if (canOpen) {
        const opened = await openExternalUrl(playlist.url);
        if (!opened) {
          Alert.alert('Could not open playlist', 'Please try again, or open Spotify and search for this playlist.');
        }
      } else {
        // If direct opening fails, show options
        Alert.alert(
          'Open Playlist',
          `Would you like to open "${playlist.title}" in Spotify?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open in Spotify',
              onPress: async () => {
                try {
                  const opened = await openExternalUrl(playlist.url);
                  if (!opened) throw new Error('Playlist URL blocked');
                } catch {
                  // If still fails, try to install Spotify
                  Alert.alert(
                    'Install Spotify',
                    'Spotify might not be installed. Would you like to install it?',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Install Spotify',
                        onPress: () => { void openExternalUrl('https://play.google.com/store/apps/details?id=com.spotify.music').then((opened) => { if (!opened) Alert.alert('Could not open store', 'Please install Spotify from your app store.'); }); }
                      }
                    ]
                  );
                }
              }
            },
            {
              text: 'Open in Browser',
              onPress: () => {
                // Convert Spotify app link to web link
                const webUrl = playlist.url.replace('spotify:', 'https://open.spotify.com/');
                void openExternalUrl(webUrl).then((opened) => {
                  if (!opened) Alert.alert('Could not open playlist', 'Please try again later.');
                });
              }
            }
          ]
        );
      }
    } catch (error) {
      logger.error('Error opening playlist:', error);
      Alert.alert('Error', 'Unable to open the playlist. Please try again later.');
    } finally {
      openingRef.current = false;
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Mood Playlists</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer} showsVerticalScrollIndicator={false}>
        <Text style={[styles.featuredHeading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Featured Today</Text>
        <LinearGradient colors={gradients[featured.id]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.featuredCard}>
          <Ionicons name={featured.icon} size={44} color="#FFFFFF" />
          <Text style={[styles.featuredTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{featured.title}</Text>
          <Text style={styles.featuredDesc}>{featured.description}</Text>
          <View style={styles.featuredRow}>
            <Text style={[styles.featuredMeta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SPOTIFY PLAYLIST</Text>
            <TouchableOpacity onPress={() => openPlaylist(featured)} style={styles.playPill}
              accessibilityRole="button" accessibilityLabel={`Play ${featured.title} in Spotify`}>
              <Ionicons name="play" size={15} color="#171233" />
              <Text style={[styles.playPillText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Play</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>

        <View style={styles.categoriesRow}>
          <Text style={[styles.categoriesHeading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Categories</Text>
        </View>
        <View style={styles.categoryGrid}>
          {categories.map((playlist) => (
            <TouchableOpacity key={playlist.id} onPress={() => openPlaylist(playlist)} activeOpacity={0.85}
              accessibilityRole="button" accessibilityLabel={`Open ${playlist.title} playlist in Spotify`}
              style={styles.categoryCard}>
              <LinearGradient colors={gradients[playlist.id] ?? ['#B3A6E6', '#D9CFF5']} style={styles.categoryArt}>
                <Ionicons name={playlist.icon} size={36} color={playlist.id === 'angry' ? '#FFFFFF' : '#171233'} />
              </LinearGradient>
              <View style={styles.categoryBody}>
                <Text style={[styles.categoryTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{playlist.title}</Text>
                <Text style={[styles.categoryDesc, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{playlist.description}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.infoCard}>
          <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>How to Use</Text>
          <Text style={styles.infoText}>• Tap any playlist card to open it in Spotify</Text>
          <Text style={styles.infoText}>• Make sure you have Spotify installed on your device</Text>
          <Text style={styles.infoText}>• Create a free Spotify account if you don&apos;t have one</Text>
          <Text style={styles.infoText}>• Follow the playlists to access them anytime</Text>
          <Text style={styles.infoText}>• Use headphones for the best experience</Text>
        </View>
      </ScrollView>

      {/* Mini player bar from the design; Play opens the featured playlist. */}
      <View style={styles.miniPlayer}>
        <View style={styles.miniArt}><Ionicons name={featured.icon} size={20} color="#FFFFFF" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.miniTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{featured.title}</Text>
          <Text style={styles.miniSub}>{featured.description}</Text>
        </View>
        <TouchableOpacity onPress={() => openPlaylist(featured)} style={styles.miniPlay}
          accessibilityRole="button" accessibilityLabel={`Play ${featured.title} in Spotify`}>
          <Ionicons name="play" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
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
    paddingTop: HEADER_TOP_PADDING,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 24,
    marginRight: 15,
  },
  backButtonText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: '#171233',
    fontSize: 17,
    fontWeight: 'bold',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  description: {
    fontSize: 16,
    color: '#4B4560',
    textAlign: 'center',
    marginBottom: 25,
    lineHeight: 24,
    backgroundColor: 'rgba(247, 240, 254, 0.9)',
    padding: 15,
    borderRadius: 20,
    fontStyle: 'italic',
  },
  playlistGrid: {
    marginBottom: 30,
  },
  playlistCard: {
    borderRadius: 24,
    padding: 20,
    marginBottom: 15,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 100,
  },
  playlistCardNarrow: {
    flexWrap: 'wrap',
    padding: 16,
  },
  playlistIconContainerNarrow: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 12,
  },
  spotifyIndicatorNarrow: {
    marginTop: 12,
    marginLeft: 60,
  },
  playlistIconContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  playlistIcon: {
    fontSize: 28,
  },
  playlistContent: {
    flex: 1,
    minWidth: 0,
    paddingRight: 10,
  },
  playlistTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 5,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  playlistDescription: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.9)',
    lineHeight: 20,
    textShadowColor: 'rgba(0,0,0,0.2)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  spotifyIndicator: {
    flexShrink: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  spotifyText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  infoCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  infoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 15,
    textAlign: 'center',
  },
  infoText: {
    fontSize: 14,
    color: '#4B4560',
    marginBottom: 8,
    lineHeight: 20,
  },
  moodGuideCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 20,
    padding: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  moodGuideTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 15,
    textAlign: 'center',
  },
  moodMappingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  moodMappingItem: {
    width: '48%',
    alignItems: 'center',
    backgroundColor: 'rgba(142, 68, 173, 0.1)',
    borderRadius: 16,
    padding: 15,
    marginBottom: 10,
  },
  moodEmoji: {
    fontSize: 24,
    marginBottom: 5,
  },
  moodLabel: {
    fontSize: 12,
    color: '#AD44A3',
    fontWeight: 'bold',
    textAlign: 'center',
  },

  featuredHeading: { fontSize: 24, fontWeight: '800', color: '#171233', marginBottom: 14 },
  featuredCard: { borderRadius: 28, padding: 22, minHeight: 230, justifyContent: 'flex-end' },
  featuredIcon: { fontSize: 40, marginBottom: 12 },
  featuredTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  featuredDesc: { fontSize: 15, color: 'rgba(255,255,255,0.92)', lineHeight: 21, marginTop: 6, maxWidth: 300 },
  featuredRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 },
  featuredMeta: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  playPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F7F0FE', borderRadius: 26, paddingHorizontal: 20, minHeight: 44, justifyContent: 'center' },
  playPillText: { fontSize: 15, fontWeight: '700', color: '#171233' },
  categoriesRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 26, marginBottom: 14 },
  categoriesHeading: { fontSize: 20, fontWeight: '800', color: '#171233' },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  categoryCard: { width: '48%', backgroundColor: '#F7F0FE', borderRadius: 24, overflow: 'hidden', marginBottom: 16, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  categoryArt: { height: 110, alignItems: 'center', justifyContent: 'center' },
  categoryIcon: { fontSize: 40 },
  categoryBody: { padding: 14 },
  categoryTitle: { fontSize: 16, fontWeight: '800', color: '#171233' },
  categoryDesc: { fontSize: 13, color: '#4B4560', lineHeight: 18, marginTop: 4 },
  miniPlayer: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 16, backgroundColor: '#F7F0FE', borderRadius: 24, padding: 12, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  miniArt: { width: 48, height: 48, borderRadius: 16, backgroundColor: '#D6DDFA', alignItems: 'center', justifyContent: 'center' },
  miniTitle: { fontSize: 15, fontWeight: '800', color: '#171233' },
  miniSub: { fontSize: 12, color: '#4B4560', marginTop: 2 },
  miniPlay: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#171233', alignItems: 'center', justifyContent: 'center' },
});
