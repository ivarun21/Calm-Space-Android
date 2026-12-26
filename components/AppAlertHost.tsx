// Soft purple popup host: renders every Alert.alert call in the app's
// own calm design — rounded lavender card, a tiny warm sun glow, gentle
// buttons — never the Android system dialog.
import { useEffect, useRef, useState } from 'react';
import { Colors } from '@/constants/Colors';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { enqueueAlert, subscribeAppAlert, type AppAlertButton, type AppAlertRequest } from '@/lib/appAlert';

export default function AppAlertHost() {
  const [current, setCurrent] = useState<AppAlertRequest | null>(null);
  const currentRef = useRef<AppAlertRequest | null>(null);
  const queueRef = useRef<AppAlertRequest[]>([]);
  const [scale] = useState(() => new Animated.Value(0.92));
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => subscribeAppAlert((request) => {
    // Capped, de-duplicated queue: a polling screen alerting on every
    // failed refresh must not stack identical dialogs the user then
    // has to tap through one by one.
    if (!currentRef.current) {
      currentRef.current = request;
      setCurrent(request);
      return;
    }
    queueRef.current = enqueueAlert(queueRef.current, currentRef.current, request);
  }), []);

  useEffect(() => {
    if (!current) return;
    scale.setValue(0.92);
    fade.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 54, useNativeDriver: true }),
    ]).start();
  }, [current, scale, fade]);

  if (!current) return null;

  const close = (button?: AppAlertButton) => {
    const next = queueRef.current.shift() ?? null;
    currentRef.current = next;
    setCurrent(next);
    button?.onPress?.();
  };

  const cancelButton = current.buttons.find((b) => b.style === 'cancel');
  const stacked = current.buttons.length > 2;

  return (
    <Modal statusBarTranslucent navigationBarTranslucent transparent animationType="none" visible onRequestClose={() => close(cancelButton)}>
      <Animated.View style={[styles.backdrop, { opacity: fade }]}>
        <Animated.View style={[styles.card, { transform: [{ scale }] }]}>
          <LinearGradient
            colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradient}
          >
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.iconWrap}>
              <View style={styles.sunGlow} />
              <Ionicons name="flower-outline" size={26} color={'#5B4BC4'} />
            </View>
            {!!current.title && <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{current.title}</Text>}
            {!!current.message && <Text style={styles.message}>{current.message}</Text>}
            <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
              {current.buttons.map((button, index) => {
                const destructive = button.style === 'destructive';
                const cancel = button.style === 'cancel';
                return (
                  <Pressable
                    key={`${button.text ?? 'OK'}-${index}`}
                    onPress={() => close(button)}
                    style={({ pressed }) => [
                      styles.button,
                      cancel && styles.buttonCancel,
                      destructive && styles.buttonDestructive,
                      pressed && styles.buttonPressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.buttonText,
                        cancel && styles.buttonTextCancel,
                        destructive && styles.buttonTextDestructive,
                      ]}
                    >
                      {button.text ?? 'OK'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            </ScrollView>
          </LinearGradient>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '88%',
    borderRadius: 28,
    overflow: 'hidden',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 12,
  },
  gradient: { padding: 26, alignItems: 'center', maxHeight: '100%' },
  scroll: { width: '100%', flexShrink: 1 },
  scrollContent: { alignItems: 'center' },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#E7E4FB',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  sunGlow: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FBDCE6',
    opacity: 0.85,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    color: '#4B4560',
    textAlign: 'center',
    marginBottom: 20,
  },
  buttons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  buttonsStacked: { flexDirection: 'column' },
  button: {
    flex: 1,
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: '#2E6BD8',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  buttonCancel: { backgroundColor: '#EFE9FB' },
  buttonDestructive: { backgroundColor: '#9D174D' },
  buttonPressed: { opacity: 0.85 },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  buttonTextCancel: { color: '#171233' },
  buttonTextDestructive: { color: '#FFFFFF' },
});
