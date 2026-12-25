import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { usePermissions } from '@/lib/useAppPermissions';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { useRef, useState } from 'react';
import { shareEmergencyLocation, type EmergencyLocationShareResult } from '@/lib/emergencyLocationSharing';
import { callHelpline } from '@/lib/callHelpline';
import CrisisHelplines from '@/components/CrisisHelplines';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { topSafePadding } from '@/lib/topSafePadding';


// Mental-health helplines. Tele-MANAS 14416 is intentionally not
// repeated here: CrisisHelplines above already shows it (with 112
// and KIRAN). Every number is its own tap target, including the
// second number on two-number helplines.
const HELPLINES: {
  name: string;
  numbers: { display: string; tel: string }[];
  time: string;
  note?: string;
}[] = [
  { name: 'Vandrevala Foundation', numbers: [{ display: '9999666555', tel: 'tel:9999666555' }], time: '24x7 | 7 days a week', note: 'WhatsApp chat support available' },
  { name: 'MPower Minds', numbers: [{ display: '1800-120-820050', tel: 'tel:1800120820050' }], time: '24 hours | 7 days a week' },
  { name: 'Fortis', numbers: [{ display: '+91-8376804102', tel: 'tel:+918376804102' }], time: '24 hours | 7 days a week' },
  { name: '1Life Suicide Prevention & Crisis Support', numbers: [{ display: '7893078930', tel: 'tel:7893078930' }], time: '5am to 12am | 7 days a week' },
  { name: 'Voice That Cares (VTC)', numbers: [{ display: '8448-8448-45', tel: 'tel:8448844845' }], time: '9am-9pm | 7 days a week' },
  { name: 'Connecting Trust Distress Helpline', numbers: [{ display: '+91-9922001122', tel: 'tel:+919922001122' }, { display: '+91-9922004305', tel: 'tel:+919922004305' }], time: '12:00 PM - 08:00 PM | 7 days a week' },
  { name: 'Roshni Trust', numbers: [{ display: '+91 8142020033', tel: 'tel:+918142020033' }, { display: '+91 8142020044', tel: 'tel:+918142020044' }], time: '11:00 AM - 9:00 PM | 7 days a week' },
  { name: 'Lifeline', numbers: [{ display: '+91-9163940404', tel: 'tel:+919163940404' }, { display: '+91-9088030303', tel: 'tel:+919088030303' }], time: '10:00 AM - 10:00 PM | 7 days a week' },
  { name: 'Mann Talks', numbers: [{ display: '+91-8686139139', tel: 'tel:+918686139139' }], time: '9:00 AM - 8:00 PM | 7 days a week' },
  { name: 'Arpita Foundation', numbers: [{ display: '+91 80 23655557', tel: 'tel:+918023655557' }, { display: '+91 80 23656667', tel: 'tel:+918023656667' }], time: '7:00 AM - 09:00 PM | 7 days a week' },
  { name: 'Speak2Us', numbers: [{ display: '9375493754', tel: 'tel:9375493754' }], time: '9am-6pm | 7 days a week' },
  { name: 'Sangath', numbers: [{ display: '011-41198666', tel: 'tel:01141198666' }], time: '10:00 AM - 6:00 PM | 7 days a week' },
  { name: 'Ankahee Helpline', numbers: [{ display: '8655486966', tel: 'tel:8655486966' }], time: '4pm-10pm | 7 days a week' },
  { name: 'Sumaitri', numbers: [{ display: '011-23389090', tel: 'tel:01123389090' }, { display: '+91-9315767849', tel: 'tel:+919315767849' }], time: '12:30 PM - 5:00 PM | 7 days a week' },
  { name: 'iCALL', numbers: [{ display: '022-25521111', tel: 'tel:02225521111' }], time: '10 AM - 8 PM | Monday to Saturday' },
  { name: 'Muktaa Helpline', numbers: [{ display: '788-788-9882', tel: 'tel:7887889882' }, { display: '080-69267931', tel: 'tel:08069267931' }], time: '12-8 PM | Monday-Saturday' },
  { name: 'Parivarthan', numbers: [{ display: '+91-7676602602', tel: 'tel:+917676602602' }], time: '1:00 PM - 10:00 PM | Monday to Friday' },
  { name: 'COOJ Mental Health Foundation (COOJ)', numbers: [{ display: '+91-6361612525', tel: 'tel:+916361612525' }], time: '01:00 PM - 07:00 PM | Monday to Friday' },
];

export default function Emergency() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile, isLoading: profileLoading, isError: profileError, refetch: refetchProfile } = useProfile(session?.user?.id);
  const { 
    isRationaleVisible, 
    setIsRationaleVisible, 
    requestPermission, 
    checkPermissionStatus 
  } = usePermissions();

  const sharingInFlight = useRef(false);
  const permissionRequestInFlight = useRef(false);
  const [isSharing, setIsSharing] = useState(false);

  const showPermissionSettingsAlert = () => {
    Alert.alert(
      'Location permission is off',
      'Location permission was turned off for Calm Space. You can turn it on in your phone settings, or use the emergency helplines below.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
      ],
    );
  };

  // Profile still loading is not a sign-in problem: say so honestly.
  const accountReady = (): boolean => {
    if (!session?.user?.id) {
      Alert.alert('Account required', 'Please sign in again before sharing your location.');
      return false;
    }
    if (profileLoading) {
      Alert.alert('Please wait', 'Your account is still loading. Please try again in a moment.');
      return false;
    }
    if (profileError || !profile) {
      // Load fail hone ko "still loading" mat kaho: Retry ya
      // dobara sign in ka rasta do. Helplines phir bhi chalti hain.
      Alert.alert(
        'Account could not be loaded',
        'Your location cannot be shared until your account loads. You can retry, sign in again, or use the emergency helplines below.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: () => { void refetchProfile(); } },
          { text: 'Sign in again', onPress: () => router.replace('/' as never) },
        ],
      );
      return false;
    }
    if (profile.id !== session.user.id) {
      Alert.alert('Account changed', 'Please sign in again before sharing your location.');
      return false;
    }
    return true;
  };

  const executeLocationSharing = async () => {
    if (sharingInFlight.current) return;
    if (!accountReady() || !session?.user?.id || !profile) return;

    sharingInFlight.current = true;
    setIsSharing(true);
    try {
      const result: EmergencyLocationShareResult = await shareEmergencyLocation(profile, session.user.id);
      if (result.success) {
        Alert.alert('Location shared', 'Your emergency location was saved for the support team.');
      } else if (result.reason === 'ACCOUNT_CHANGED') {
        Alert.alert('Account changed', 'Please sign in again before sharing your location.');
      } else if (result.reason === 'PERMISSION_DENIED') {
        const { canAskAgain } = await checkPermissionStatus('location');
        if (!canAskAgain) showPermissionSettingsAlert();
        else Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      } else if (result.reason === 'INVALID_LOCATION' || result.reason === 'LOCATION_UNAVAILABLE') {
        Alert.alert('Location unavailable', 'Turn on location on your phone and try again. Emergency helplines are still available below.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: () => { void executeLocationSharing(); } },
        ]);
      } else {
        Alert.alert('Sharing failed', 'Your location was not confirmed as saved. Please try again or use an emergency helpline.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: () => { void executeLocationSharing(); } },
        ]);
      }
    } finally {
      sharingInFlight.current = false;
      setIsSharing(false);
    }
  };

  const handleShareLocation = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    if (!accountReady()) return;
    permissionRequestInFlight.current = true;
    try {
      const { status, canAskAgain } = await checkPermissionStatus('location');
      if (status === 'granted') {
        await executeLocationSharing();
      } else if (!canAskAgain) {
        // Permanently denied: the system prompt will not appear
        // again, so point to Settings instead of the rationale.
        showPermissionSettingsAlert();
      } else {
        setIsRationaleVisible(true);
      }
    } catch {
      Alert.alert('Location unavailable', 'Please try again. Emergency helplines remain available.');
    } finally {
      permissionRequestInFlight.current = false;
    }
  };

  const onRationaleConfirm = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    permissionRequestInFlight.current = true;
    setIsRationaleVisible(false);
    try {
      const granted = await requestPermission('location');
      if (granted) {
        await executeLocationSharing();
      } else {
        const { canAskAgain } = await checkPermissionStatus('location');
        if (!canAskAgain) showPermissionSettingsAlert();
        else Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      }
    } finally {
      permissionRequestInFlight.current = false;
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <ScrollView contentContainerStyle={styles.contentContainer}>
        {/* Title */}
        <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Emergency Support</Text>
        <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Help is just a tap away.</Text>

        {/* Crisis numbers first: 112, Tele-MANAS, KIRAN */}
        <CrisisHelplines />

        {/* Share Location Button */}
        <TouchableOpacity
          onPress={handleShareLocation}
          style={[styles.shareLocationButton, isSharing && { opacity: 0.6 }]}
          disabled={isSharing}
          accessibilityRole="button"
          accessibilityLabel={isSharing ? 'Sharing your location' : 'Share my location'}
          accessibilityState={{ disabled: isSharing, busy: isSharing }}
        >
          <Ionicons name="location-outline" size={20} color="#5B4BC4" />
          <Text style={[styles.shareLocationButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSharing ? 'Sharing...' : 'Share My Location'}</Text>
          <Text style={styles.buttonDescription}>{isSharing ? 'Getting your location, please wait' : 'Send your location to the support team'}</Text>
        </TouchableOpacity>

        {/* Emergency Hotline */}
        <TouchableOpacity
          onPress={() => void callHelpline('tel:102')}
          style={styles.hotlineButton}
          accessibilityRole="button"
          accessibilityLabel="Call ambulance on 102"
        >
          <Ionicons name="call-outline" size={20} color="#9D174D" />
          <Text style={[styles.hotlineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Ambulance: 102</Text>
          <Text style={styles.buttonDescription}>24/7 ambulance service</Text>
        </TouchableOpacity>

        {/* Mental Health Helplines */}
        <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mental Health Helplines</Text>

        {HELPLINES.map((helpline) => (
          <View key={helpline.name} style={styles.helplineButton}>
            <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.name}</Text>
            {helpline.numbers.map((number) => (
              <TouchableOpacity
                key={number.tel}
                onPress={() => void callHelpline(number.tel, number.display, helpline.name)}
                style={{ minHeight: 44, justifyContent: 'center' }}
                accessibilityRole="button"
                accessibilityLabel={`Call ${helpline.name} on ${number.display}`}
              >
                <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{number.display}</Text>
              </TouchableOpacity>
            ))}
            <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.time}</Text>
            {!!helpline.note && <Text style={styles.helplineNote}>{helpline.note}</Text>}
          </View>
        ))}
      </ScrollView>

      <PanelTabBar panel="student" active="sos" isPeer={profile?.type === 'PEER'} />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={onRationaleConfirm}
        onCancel={() => setIsRationaleVisible(false)}
        title="Location Access Required"
        description="In an emergency, your exact location will be sent to our support team only when you tap 'Share My Location'. We never track your location in the background."
        iconName="pin"
        buttonText="Allow Location Access"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    alignItems: 'center',
    paddingTop: topSafePadding(100, 76),
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  backButton: {
    position: 'absolute',
    top: topSafePadding(44, 12),
    left: 20,
    zIndex: 10,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    borderWidth: 2,
    borderColor: '#5B4BC4',
  },
  backButtonText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: 'bold',
  },
  title: {
    color: '#171233',
    fontSize: 32,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: '#4B4560',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 40,
  },
  shareLocationButton: {
    marginBottom: 20,
    padding: 20,
    backgroundColor: '#EFE9FB',
    borderRadius: 28,
    alignItems: 'center',
    width: '90%',
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  shareLocationButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  shareLocationButtonText: {
    color: '#171233',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  hotlineButton: {
    marginBottom: 20,
    padding: 20,
    backgroundColor: '#FBDCE6',
    borderRadius: 28,
    alignItems: 'center',
    width: '90%',
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    borderWidth: 1,
    borderColor: '#F3C6D8',
  },
  hotlineButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  hotlineButtonText: {
    color: '#9D174D',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  buttonDescription: {
    color: '#4B4560',
    fontSize: 14,
    textAlign: 'center',
  },
  sectionTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 15,
  },
  helplineButton: {
    marginBottom: 15,
    padding: 15,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    width: '90%',
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: '#E7E4FB',
  },
  helplineButtonText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  helplineNumber: {
    color: '#2E6BD8',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  helplineTime: {
    color: '#4B4560',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 2,
  },
  helplineNote: {
    color: '#4B4560',
    fontSize: 12,
    textAlign: 'center',
    fontStyle: 'italic',
  },
});
