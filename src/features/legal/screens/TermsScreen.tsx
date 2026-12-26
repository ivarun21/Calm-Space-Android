// Terms of service screen.
import { useFonts } from 'expo-font';
import { useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';

import { Colors } from '@/constants/Colors';
import { globalStyles } from '@/constants/GlobalStyles';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';


export default function TermsPage() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    Tinos: require('@/assets/fonts/Tinos-Regular.ttf'),
  });

  // Font peeche load hota hai; screen fallback font se turant
  // khulti hai, spinner par nahi rukti.
  void fontsLoaded;
  void fontError;

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScreenHeader title="Terms and Conditions" icon="document-text-outline" left={<BackButton onPress={() => router.back()} accessibilityLabel="Go back" />} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <View
          style={{
            backgroundColor: Colors.surface,
            borderRadius: 16,
            padding: 20,
            borderWidth: 1,
            borderColor: Colors.border,
            shadowColor: Colors.shadow,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.18,
            shadowRadius: 5,
            elevation: 4,
          }}
        >
          <Text style={[globalStyles.body, { fontSize: 18, lineHeight: 26, color: Colors.text }]}>
            Welcome to Calm Space!
            {"\n\n"}
            By using this app, you agree to the following terms and conditions:
            {"\n\n"}
            1. You will use this app for lawful and respectful purposes only.
            {"\n\n"}
            2. Community posts, comments, and messages must not contain harassment, hate speech, sexual content, spam, or anything that harms others. You can report any post, comment, or user, and block any user, from the options menu on that content or chat.
            {"\n\n"}
            3. We may remove content and suspend or delete accounts that break these rules, including after reviewing user reports.
            {"\n\n"}
            4. Calm Space supports mental wellness but is not an emergency service and does not replace professional medical care. In an emergency, contact local emergency services or the helplines listed in the app.
            {"\n\n"}
            5. Your password is never kept anywhere in a way anyone can read it. Only a locked code of it is kept, so no one can find your real password from it, not even us.
            {"\n\n"}
            6. Your messages, journal, gratitude notes, and booking reasons stay locked with your own password. No one else can read them, not even our support team. Your data is only yours, and the whole system is made to keep it safe.
            {"\n\n"}
            7. Your personal details will be handled according to our privacy policy. You can delete your account and data from Settings, or by emailing helpdesk.calmspaces@sgtuniversity.org.
            {"\n\n"}
            8. The app is provided &quot;as is&quot; without warranties of any kind.
            {"\n\n"}
            9. We may update these terms at any time. Continued use means you accept the new terms.
            {"\n\n"}
            10. For questions, contact helpdesk.calmspaces@sgtuniversity.org.
            {"\n\n"}
            Thank you for using our app!
          </Text>
        </View>
        <MedicalDisclaimer />
        <Text style={{ marginTop: 16, textAlign: 'center', fontSize: 11, color: '#8A84A3' }}>
          Developed by Varun Kumar and Harsh Dalal
        </Text>
      </ScrollView>
    </View>
  );
}
