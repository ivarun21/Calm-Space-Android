import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ImageBackground, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { buildHelpFallbackRow, buildHelpMessageRow, helpSendErrorMessage, isMissingSenderColumn, validateHelpContact } from '@/lib/helpMessage';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateText } from '@/lib/validation';
import { BackButton } from '@/components/BackButton';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { requestEventPush } from '@/lib/notificationService';
import { ensureSession } from '@/lib/ensureSession';

// Keep the existing back-button offset, but grow it past taller status bars/notches.
const BACK_TOP = topSafePadding(50, 20);

export default function Help() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const sendInFlight = useRef(false);

  // Signed-in users: naam/email/registration apne aap bhar jaye.
  useEffect(() => {
    let alive = true;
    void (async () => {
      // Session purana ho to pehle taaza karo, warna signed-in
      // user bhi bina naam ke help bhejta tha aur Admin ko
      // push nahi jata tha.
      const session = await ensureSession();
      const auth = { user: session?.user ?? null };
      if (!alive || !auth.user) return;
      const { data: profile } = await supabase
        .from('profiles').select('name, email, registration_number')
        .eq('id', auth.user.id).maybeSingle();
      if (!alive) return;
      if (profile?.name) setName((prev) => (prev ? prev : profile.name));
      const autofillEmail = profile?.email || auth.user.email || '';
      if (autofillEmail) setEmail((prev) => (prev ? prev : autofillEmail));
      if (profile?.registration_number) {
        const reg = String(profile.registration_number);
        setRegistrationNumber((prev) => (prev ? prev : reg));
      }
    })();
    return () => { alive = false; };
  }, []);

  const handleSendMessage = async () => {
    if (sendInFlight.current || isLoading) return;
    if (!message.trim()) {
      Alert.alert('Error', 'Please enter a message before sending.');
      return;
    }
    const contact = validateHelpContact({ name, email, registrationNumber });
    if (!contact.ok) {
      Alert.alert('Details needed', contact.error);
      return;
    }
    const checked = validateText(message, {
      label: 'Message', maxLength: FIELD_LIMITS.helpMessage,
    });
    if (!checked.ok) {
      Alert.alert('Invalid message', checked.error);
      return;
    }

    sendInFlight.current = true;
    setIsLoading(true);
    const sendWork = async (): Promise<void> => {
      // Insert help message into the help table
      // No .select() returning: anonymous callers may insert help
      // requests but must never read the help table back.
      // Signed-in sender identity goes with the request so admins
      // know who asked; pre-login help stays anonymous.
      const session = await ensureSession();
      const auth = { user: session?.user ?? null };
      let sender: {
        id: string | null; name: string; type: string | null;
        email: string; registrationNumber: string | null;
      } = {
        id: null, name: contact.name, type: null,
        email: contact.email, registrationNumber: contact.registrationNumber,
      };
      if (auth.user) {
        const { data: profile } = await supabase
          .from('profiles').select('name, type, email, registration_number')
          .eq('id', auth.user.id).maybeSingle();
        sender = {
          id: auth.user.id,
          name: profile?.name || contact.name,
          type: profile?.type ?? null,
          email: profile?.email || auth.user.email || contact.email,
          registrationNumber: profile?.registration_number
            ? String(profile.registration_number)
            : contact.registrationNumber,
        };
      }
      // Row id pehle se bana lo: help row wapas padhna sirf Admin
      // ko allowed hai, isliye insert ke baad id mil hi nahi
      // sakta. Isi id se Admin ko closed-app push jayega (server
      // row + sender + umar verify karta hai). Id column live
      // schema se alag nikla to bina id ke dobara bhej do — help
      // kabhi push ki wajah se nahi rukegi.
      const helpId = generateIdempotencyKey();
      const helpRow = buildHelpMessageRow(checked.value, new Date(), sender);
      let { error } = await supabase
        .from('help')
        .insert([{ ...helpRow, id: helpId }]);
      let insertedWithId = !error;
      if (error && isMissingSenderColumn(error)) {
        // Contact columns not live yet: naam/email message ke upar
        // likh kar bhej do taaki admin ko phir bhi pata chale.
        const fallbackRow = buildHelpFallbackRow(checked.value, new Date(), sender);
        ({ error } = await supabase.from('help')
          .insert([{ ...fallbackRow, id: helpId }]));
        insertedWithId = !error;
        if (error) {
          ({ error } = await supabase.from('help').insert([fallbackRow]));
          insertedWithId = false;
        }
      } else if (error?.code === '22P02') {
        // Live help.id uuid nahi hai: bina id ke bhej do.
        ({ error } = await supabase.from('help').insert([helpRow]));
        insertedWithId = false;
      }
      // Bina login wali help par push nahi banta (koi actor nahi
      // jise server verify kare); woh Admin ko list/badge mein
      // dikhti hai.
      if (!error && insertedWithId && auth.user) {
        void requestEventPush('help_request', helpId);
      }

      if (error) {
        logger.error('Error sending help message:', { code: error.code });
        Alert.alert('Error', helpSendErrorMessage(error));
      } else {
        logger.debug('Help message sent successfully');
        Alert.alert('Success', 'Your help request has been sent successfully!\n\nOur support team will review it shortly.');
        setMessage('');
      }
    };
    try {
      await Promise.race([
        sendWork(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('help-send-timeout')), 20000)),
      ]);
    } catch (error) {
      if (error instanceof Error && error.message === 'help-send-timeout') {
        Alert.alert('Taking too long', 'Sending is taking too long. Please check your connection and try again.');
      } else {
        logger.error('Unexpected error:', error);
        Alert.alert('Error', 'An unexpected error occurred. Please try again.');
      }
    } finally {
      sendInFlight.current = false;
      setIsLoading(false);
    }
  };

  return (
    <ImageBackground
      style={{ flex: 1, backgroundColor: 'transparent' }} // Evening Calm lavender background
      resizeMode="cover"
    >
      <KeyboardAvoidingView
        style={[styles.container, { paddingBottom: keyboardInset }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={40}
      >
        {/* Back Button - Top Left */}
        <View style={styles.backButtonContainer}>
          <BackButton onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/'); }} style={styles.backButton} accessibilityLabel="Go back" />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.contentContainer}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Help & Support</Text>
            <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              Need assistance? Send us a message.
            </Text>

            {/* Name / Email mandatory, registration optional */}
            <View style={styles.fieldContainer}>
              <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your Name *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="Enter your full name"
                placeholderTextColor="#6E6A85"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                maxLength={INPUT_LIMITS.name}
                accessibilityLabel="Your name"
              />
            </View>
            <View style={styles.fieldContainer}>
              <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your Email *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="e.g., name@example.com"
                placeholderTextColor="#6E6A85"
                value={email}
                onChangeText={(text) => setEmail(text.toLowerCase().trim())}
                keyboardType="email-address"
                autoCapitalize="none"
                maxLength={INPUT_LIMITS.email}
                accessibilityLabel="Your email"
              />
            </View>
            <View style={styles.fieldContainer}>
              <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Registration Number (Optional)</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="Enter if you have one"
                placeholderTextColor="#6E6A85"
                value={registrationNumber}
                onChangeText={(text) => setRegistrationNumber(text.replace(/[^0-9]/g, ''))}
                keyboardType="numeric"
                maxLength={15}
                accessibilityLabel="Registration number, optional"
              />
            </View>

            {/* Message Input */}
            <View style={styles.messageContainer}>
              <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your Message</Text>
              <TextInput
                style={styles.textInput}
                placeholder="Describe your issue or question..."
                placeholderTextColor="#6E6A85"
                value={message}
                onChangeText={setMessage}
                multiline
                numberOfLines={6}
                textAlignVertical="top"
                maxLength={FIELD_LIMITS.helpMessage}
                accessibilityLabel="Your message"
              />
            </View>

            {/* Send Button */}
            <TouchableOpacity
              style={[styles.sendButton, isLoading && styles.sendButtonDisabled]}
              onPress={handleSendMessage}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityState={{ disabled: isLoading, busy: isLoading }}
            >
              <Text style={[styles.sendButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {isLoading ? 'Sending...' : 'Send Message'}
              </Text>
            </TouchableOpacity>

            {/* Help Information */}
            <View style={styles.helpInfoContainer}>
              <Text style={[styles.helpInfoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Common Issues:</Text>
              <Text style={styles.helpInfoText}>• Login problems</Text>
              <Text style={styles.helpInfoText}>• Registration issues</Text>
              <Text style={styles.helpInfoText}>• Account approval status</Text>
              <Text style={styles.helpInfoText}>• Technical difficulties</Text>
              <Text style={styles.helpInfoText}>• Feature requests</Text>
            </View>
            <MedicalDisclaimer />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backButtonContainer: {
    position: 'absolute',
    top: BACK_TOP,
    left: 20,
    zIndex: 10,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  backButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  scrollContainer: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 100,
    paddingBottom: 40,
  },
  contentContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 24,
    elevation: 8,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#5B4BC4',
    textAlign: 'center',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 16,
    color: '#4B4560',
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  messageContainer: {
    marginBottom: 24,
  },
  fieldContainer: {
    marginBottom: 16,
  },
  fieldInput: {
    backgroundColor: '#F8F1FC',
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    color: '#171233',
    borderWidth: 2,
    borderColor: '#E7E0F5',
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: '#F8F1FC',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#171233',
    minHeight: 120,
    borderWidth: 2,
    borderColor: '#E7E0F5',
    textAlignVertical: 'top',
  },
  sendButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 16,
    paddingHorizontal: 40,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 24,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  sendButtonDisabled: {
    backgroundColor: '#C9C2DE',
  },
  sendButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  helpInfoContainer: {
    backgroundColor: '#F8F1FC',
    borderRadius: 12,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#5B4BC4',
  },
  helpInfoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 8,
  },
  helpInfoText: {
    fontSize: 14,
    color: '#4B4560',
    marginBottom: 4,
    lineHeight: 20,
  },
});
