import { useEffect, useRef } from 'react';
import type * as React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

// Har digit ka alag box, OTP jaisa. Tap karne par keyboard khulta hai,
// digit bharta jata hai, box mein band gola dikhta hai.
export default function PinBoxes({ value, onChange, onComplete, label, autoFocus, onFocus, showDigits, inputRef: outerRef, active = true, onRowPress }: {
  value: string;
  onChange: (v: string) => void;
  // 6 digit poore hote hi ek baar: PIN/OTP/authenticator khud
  // submit/on ho jata hai, button dabana nahi padta. Galat code
  // par ek digit mita kar dobara dalne se phir chalega.
  onComplete?: (v: string) => void;
  label: string;
  autoFocus?: boolean;
  onFocus?: (event: { target?: unknown }) => void;
  // Email/authenticator code mein digit dikhta hai, PIN mein band gola.
  showDigits?: boolean;
  inputRef?: React.RefObject<React.ElementRef<typeof TextInput> | null>;
  // Do row hon (PIN + Confirm) to blue box sirf usi row mein
  // dikhe jiski baari hai (Varun, 26 Dec 2026): pehle dono
  // row ke pehle box blue dikhte the. Ek row wali jagah par
  // default true, wahan hamesha blue rahega.
  active?: boolean;
  // Row par tap ho to pehle ye chale. true lautaye to tap
  // yahin ruk jayega: Confirm row par tap karne se focus
  // upar wali PIN row par jata hai, number first se shuru.
  onRowPress?: () => boolean;
}) {
  const ownRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const inputRef = outerRef ?? ownRef;
  // Keyboard band karke box par tap karne par keyboard nahi
  // khulta tha (Varun, 26 Dec 2026): input pehle se focused
  // hota tha, isliye focus() kuch nahi karta tha. Pehle blur,
  // phir focus: keyboard har tap par pakka khulega.
  const openKeyboard = () => {
    if (onRowPress?.()) return;
    inputRef.current?.blur();
    setTimeout(() => inputRef.current?.focus(), 50);
  };
  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(openKeyboard, 350);
    return () => clearTimeout(timer);
    // Sirf pehli baar khulne par.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
      <View style={styles.boxWrap}>
        <Pressable
          style={styles.boxes}
          onPress={openKeyboard}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={[styles.box, active && (value.length === i || (value.length === 6 && i === 5)) && styles.boxActive]}>
              <Text style={[styles.boxText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{value[i] ? (showDigits ? value[i] : '●') : ''}</Text>
            </View>
          ))}
        </Pressable>
        {/* Input boxon ke upar poora faila hai: tap seedha input
            par lagta hai, isliye keyboard pakka khulta hai.
            Pehle ye 1x1 chhupa tha aur tap sirf Pressable par
            lagta tha. */}
        <TextInput
          ref={inputRef}
          style={styles.hidden}
          value={value}
          onChangeText={(v) => {
            const clean = v.replace(/\D/g, '').slice(0, 6);
            onChange(clean);
            if (clean.length === 6 && value.length < 6) onComplete?.(clean);
          }}
          keyboardType="number-pad"
          secureTextEntry={!showDigits}
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={6}
          showSoftInputOnFocus
          onPressIn={openKeyboard}
          onFocus={onFocus}
          accessibilityLabel={label}
          caretHidden
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 18 },
  label: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  boxWrap: { position: 'relative' },
  boxes: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  box: {
    width: 46, height: 58, borderRadius: 16, backgroundColor: '#F7F0FE',
    borderWidth: 1, borderColor: '#E7E0F5', alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: '#5B4BC4', borderWidth: 2 },
  boxText: { fontSize: 20, color: '#171233' },
  hidden: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    opacity: 0, color: 'transparent',
  },
});
