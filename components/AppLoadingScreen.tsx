import { ActivityIndicator, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';

// App open se home tak sirf yahi ek loading screen dikhti hai:
// wahi gradient, sirf circle, koi text nahi (Varun, 22 Dec 2026).
// Splash, session/role guard, MFA check, login redirect aur PIN
// check sab isi ko use karte hain, taaki do loading screen na lagein.
export default function AppLoadingScreen({
  overlay = false,
  zIndex = 80,
  elevation = 24,
}: {
  overlay?: boolean;
  zIndex?: number;
  elevation?: number;
}) {
  return (
    <LinearGradient
      colors={Colors.backgroundGradient}
      locations={Colors.backgroundGradientLocations}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      accessibilityViewIsModal={overlay}
      style={[
        styles.container,
        overlay && [styles.overlay, { zIndex, elevation }],
      ]}
    >
      <ActivityIndicator size="large" color="#5B4BC4" accessibilityLabel="Loading" />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F1E7FA',
    padding: 24,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
