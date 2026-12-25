import { topSafePadding } from '@/lib/topSafePadding';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function PrivacyPolicy() {
  const router = useRouter();

  const sections = [
    {
      title: '1. Information We Collect',
      items: [
        'Profile Information: When you register, we collect your name, email address, registration number, course, phone number, and date of birth (used only to confirm you meet the minimum age).',
        'Mood Logs: Mood entries you save are kept safely with your account so your trends can be shown to you.',
        'Journal and Gratitude Entries: These are kept safely with your account so they follow you to a new phone. They stay locked with your own password. No one else can read them, not even our support team.',
        'Messages and Community Content: Your chat messages stay locked with your own password, and only you and the person you are talking to can read them. Community posts and comments are visible to other signed-in users.',
        'Bookings and Help Requests: Session booking details and messages you send through the Help form are kept so experts and our support team can respond. The reason you write for a booking stays locked with your own password, and no one else can read it.',
        'Notifications: If you allow notifications, we keep a note of your phone so we can send you message and announcement notifications. You can turn notifications off in your device settings.',
        'Reports and Blocks: If you report content or block a user, we keep that report or block so our team can review it and keep blocked content hidden from you. The reported user is not told who reported them.',
        'Location Data: We take your exact location ONLY when you yourself use the "Share My Location" feature in the Emergency tab, so help can reach you.',
        'Background Location: We do NOT collect your location in the background.',
        'We do not sell your data, show ads, or follow you around other apps.'
      ]
    },
    {
      title: '2. How We Use Your Information',
      items: [
        'To provide mental wellness support and resources.',
        'To help in an emergency by sharing your location with the people who respond.',
        'To display your mood trends and journaling history.',
        'To review reported content and keep the community safe.'
      ]
    },
    {
      title: '3. Data Sharing and Disclosure',
      items: [
        'Emergency Responders: Your location is shared with authorized responders during an active emergency request.',
        'Keeping the app running: Your account details are kept in a safe place so the app can work on your phone and follow you to a new phone. Nothing of yours is sold or given away.',
        'Legal Requirements: We may disclose information if required by law.'
      ]
    },
    {
      title: '4. Your Rights and Data Deletion',
      items: [
        'You can view and edit your profile information in the Settings screen.',
        'Students can delete their entire account and everything saved with it (profile, mood logs, messages, community posts, bookings, location history) with the "Delete Account & Data" button in Settings. Journal and gratitude entries are also removed. This cannot be undone.',
        'Anyone who cannot access the app, can request account and data deletion by emailing helpdesk.calmspaces@sgtuniversity.org from their registered email address.',
        'You can delete your own community posts at any time, and block any user so you stop exchanging new messages with them; your old messages with them stay visible to you.'
      ]
    },
    {
      title: '5. Data Retention',
      items: [
        'We keep your account and your details only while your account exists. When you delete your account, everything saved with it is deleted as described above. We do not keep a copy for ads or anything else.',
        'Location shared during an SOS request is kept only so responders and our support team can act on that request, and is deleted with your account.',
        'Journal and gratitude entries are kept only while your account exists and are removed when you delete your account.'
      ]
    },
    {
      title: '6. Security',
      items: [
        'Your password is never kept anywhere in a way anyone can read it. Only a locked code of it is kept, so no one can find your real password from it, not even us.',
        'Your messages, journal, gratitude notes, and booking reasons stay locked with your own password. No one else can read them, not even our support team. Your data is only yours, and the whole system is made to keep it safe.'
      ]
    }
  ];

  return (
    <LinearGradient
      colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations}
      style={styles.container}
    >
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Privacy Policy</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.effectiveDate, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Effective Date: December 14, 2026</Text>
        <Text style={styles.introText}>
          Calm Space is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and share your information when you use the Calm Space mobile application.
        </Text>

        {sections.map((section, index) => (
          <View key={index} style={styles.section}>
            <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{section.title}</Text>
            {section.items.map((item, itemIndex) => (
              <View key={itemIndex} style={styles.bulletRow}>
                <Text style={[styles.bullet, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>•</Text>
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>
        ))}

        <View style={styles.footer}>
          <Text style={[styles.footerTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>7. Contact Us</Text>
          <Text style={styles.footerText}>
            If you have questions about this policy, please contact us at helpdesk.calmspaces@sgtuniversity.org.
          </Text>
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: Colors.surface,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  backButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    minWidth: 0,
    paddingHorizontal: 8,
    color: Colors.text,
    fontSize: 20,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 44,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  effectiveDate: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 10,
    fontWeight: '600',
  },
  introText: {
    fontSize: 16,
    color: Colors.text,
    lineHeight: 22,
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 12,
  },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingLeft: 8,
  },
  bullet: {
    fontSize: 18,
    color: Colors.primary,
    marginRight: 8,
    lineHeight: 22,
  },
  bulletText: {
    fontSize: 15,
    color: Colors.text,
    lineHeight: 21,
    flex: 1,
  },
  footer: {
    marginTop: 20,
    padding: 20,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  footerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 8,
  },
  footerText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20,
  },
});
