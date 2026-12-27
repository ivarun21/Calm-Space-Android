import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { CRISIS_HELPLINES, crisisHelplineTelUrl } from '@/lib/crisisHelplines';
import { callHelpline } from '@/lib/callHelpline';
import {
  readEffectiveAppVersion,
  decideAppUpdate,
  fetchAppVersionConfig,
  isUpdateSnoozed,
  openPlayStore,
  PLAY_STORE_WEB_URL,
  readCachedAppVersionConfig,
  readUpdateSnooze,
  snoozeUpdate,
  type AppUpdateDecision,
} from '@/lib/appUpdate';

// App khulte hi (aur wapas foreground aane par) Play Store update
// check. Naya version ho to upar sundar banner, Update button seedha
// Play Store le jata hai, Later se ek din chup. Version bahut purana
// ho to poori screen force update ki, lekin SOS helpline number
// wahan bhi dikhte hain taaki emergency mein koi fase nahi. Check
// fail ho to kuch nahi dikhta, app normal chalta hai.
export default function AppUpdateGate() {
  const insets = useSafeAreaInsets();
  const [decision, setDecision] = useState<AppUpdateDecision>({ kind: 'none' });
  const [dismissed, setDismissed] = useState(false);
  const checkingRef = useRef(false);

  const check = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    try {
      // Save wali setting pehle lagao, taaki compulsory update wala
      // purana app network ka wait kiye bina turant ruk jaye. Phir
      // taaza setting aakar use badal degi.
      const cached = await readCachedAppVersionConfig();
      if (cached) {
        const cachedDecision = decideAppUpdate((await readEffectiveAppVersion()).code, cached);
        if (cachedDecision.kind === 'force') setDecision(cachedDecision);
      }
      const config = await fetchAppVersionConfig();
      const next = decideAppUpdate((await readEffectiveAppVersion()).code, config);
      if (next.kind === 'optional') {
        const snooze = await readUpdateSnooze();
        if (isUpdateSnoozed(snooze, next.config.latestVersionCode, Date.now())) {
          setDecision({ kind: 'none' });
          return;
        }
      }
      setDismissed(false);
      setDecision(next);
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  // Compulsory update par back button se bhi app aage nahi badhega.
  useEffect(() => {
    if (decision.kind !== 'force') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [decision.kind]);

  if (decision.kind === 'none' || dismissed) return null;
  const { config } = decision;
  const message = config.updateMessage
    || (decision.kind === 'force'
      ? 'This version is no longer supported. Please update Calm Space from the Play Store to continue.'
      : 'A new version of Calm Space is available. Update for a better experience.');

  if (decision.kind === 'optional') {
    return (
      <View
        style={[styles.bannerWrap, { top: insets.top + 10 }]}
        accessibilityRole="alert"
        accessibilityLabel="Update available"
      >
        <LinearGradient
          colors={['#FFFFFF', '#EFE9FB']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.banner}
        >
          <View style={styles.bannerIcon}>
            <Ionicons name="cloud-download-outline" size={22} color={'#5B4BC4'} />
          </View>
          <View style={styles.bannerTextWrap}>
            <View style={styles.bannerTitleRow}>
              <Text style={[styles.bannerTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Update available</Text>
              <TouchableOpacity activeOpacity={0.85}
                onPress={() => {
                  setDismissed(true);
                  void snoozeUpdate(config.latestVersionCode);
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss update banner"
                style={styles.bannerClose}
              >
                <Ionicons name="close" size={18} color={'#4B4560'} />
              </TouchableOpacity>
            </View>
            <Text style={styles.bannerText}>{message}</Text>
            <View style={styles.bannerButtons}>
              <TouchableOpacity activeOpacity={0.85}
                onPress={() => { void openPlayStore(); }}
                accessibilityRole="button"
                accessibilityLabel="Update Calm Space on Play Store"
                style={styles.updateButtonSmall}
              >
                <Text style={[styles.updateButtonSmallText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Update</Text>
              </TouchableOpacity>
              <TouchableOpacity activeOpacity={0.85}
                onPress={() => {
                  setDismissed(true);
                  void snoozeUpdate(config.latestVersionCode);
                }}
                accessibilityRole="button"
                accessibilityLabel="Update later"
                style={styles.laterButton}
              >
                <Text style={[styles.laterButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Later</Text>
              </TouchableOpacity>
            </View>
          </View>
        </LinearGradient>
      </View>
    );
  }

  // Force update: app aage nahi badhega, sirf Update Now button aur
  // emergency helpline. Koi Later nahi, back button bhi band hai.
  return (
    <View style={styles.forceWrap} accessibilityRole="alert" accessibilityLabel="Please update Calm Space">
      <ScrollView
        contentContainerStyle={[
          styles.forceContent,
          { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={['#FFFFFF', '#EFE9FB']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.forceCard}
        >
          <View style={styles.forceIcon}>
            <Ionicons name="cloud-download-outline" size={40} color={'#5B4BC4'} />
          </View>
          <Text style={[styles.forceTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Please update Calm Space</Text>
          <Text style={styles.forceText}>{message}</Text>
          <TouchableOpacity activeOpacity={0.85}
            onPress={() => { void openPlayStore(); }}
            accessibilityRole="button"
            accessibilityLabel="Update Calm Space on Play Store"
            style={styles.updateButton}
          >
            <Ionicons name="logo-google-playstore" size={20} color="#FFFFFF" />
            <Text style={[styles.updateButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Update Now</Text>
          </TouchableOpacity>
          <Text style={styles.storeLinkText}>
            If the store does not open, visit:{'\n'}{PLAY_STORE_WEB_URL}
          </Text>
        </LinearGradient>

        <Text style={[styles.helplineHeading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Emergency help</Text>
        {CRISIS_HELPLINES.map((helpline) => (
          <TouchableOpacity activeOpacity={0.85}
            key={helpline.id}
            onPress={() => { void callHelpline(crisisHelplineTelUrl(helpline), helpline.displayNumber, helpline.name); }}
            accessibilityRole="button"
            accessibilityLabel={`Call ${helpline.name} on ${helpline.displayNumber}`}
            style={styles.helplineRow}
          >
            <View style={styles.helplineIcon}>
              <Ionicons name="call" size={18} color={'#5B4BC4'} />
            </View>
            <View style={styles.helplineTextWrap}>
              <Text style={[styles.helplineName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.name}</Text>
              <Text style={styles.helplineDesc}>{helpline.description}</Text>
            </View>
            <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.displayNumber}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bannerWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 10000,
    elevation: 14,
  },
  banner: {
    flexDirection: 'row',
    gap: 12,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#D9CFF5',
    padding: 14,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
  },
  bannerIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextWrap: { flex: 1 },
  bannerTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bannerClose: { width: 44, height: 44, marginTop: -12, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  bannerTitle: { color: '#171233', fontSize: 16, fontWeight: 'bold' },
  bannerText: { color: '#4B4560', fontSize: 13, marginTop: 2, lineHeight: 18 },
  bannerButtons: { flexDirection: 'row', gap: 10, marginTop: 10 },
  updateButtonSmall: {
    backgroundColor: '#2E6BD8',
    borderRadius: 999,
    paddingVertical: 9,
    paddingHorizontal: 22,
    minHeight: 44,
    justifyContent: 'center',
  },
  updateButtonSmallText: { color: '#FFFFFF', fontSize: 14, fontWeight: 'bold' },
  laterButton: {
    borderRadius: 999,
    paddingVertical: 9,
    paddingHorizontal: 18,
    minHeight: 40,
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  laterButtonText: { color: '#5B4BC4', fontSize: 14, fontWeight: 'bold' },
  forceWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10001,
    elevation: 16,
    backgroundColor: '#F1E7FA',
  },
  forceContent: { paddingHorizontal: 20, flexGrow: 1, justifyContent: 'center' },
  forceCard: {
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#D9CFF5',
    padding: 24,
    alignItems: 'center',
  },
  forceIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  forceTitle: { color: '#171233', fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
  forceText: {
    color: '#4B4560',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  updateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#2E6BD8',
    borderRadius: 999,
    paddingVertical: 14,
    paddingHorizontal: 28,
    minHeight: 52,
    justifyContent: 'center',
  },
  updateButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  storeLinkText: { color: '#4B4560', fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 14 },
  helplineHeading: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 24,
    marginBottom: 10,
  },
  helplineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
    padding: 14,
    marginBottom: 10,
    minHeight: 56,
  },
  helplineIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FBDCE6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helplineTextWrap: { flex: 1 },
  helplineName: { color: '#171233', fontSize: 15, fontWeight: 'bold' },
  helplineDesc: { color: '#4B4560', fontSize: 12, marginTop: 1 },
  helplineNumber: { color: '#5B4BC4', fontSize: 16, fontWeight: 'bold' },
});
