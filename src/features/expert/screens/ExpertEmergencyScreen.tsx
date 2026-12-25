import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View , Linking } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { usePermissions } from '@/lib/useAppPermissions';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { useRef, useState } from 'react';
import { isEmergencyLocationOwner, shareEmergencyLocation, type EmergencyLocationShareResult } from '@/lib/emergencyLocationSharing';
import { callHelpline } from '@/lib/callHelpline';
import CrisisHelplines from '@/components/CrisisHelplines';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';


// Keep the existing offsets, but grow them on devices with a taller status bar/notch.
const BACK_TOP = topSafePadding(40, 20);
const CONTENT_TOP_PADDING = topSafePadding(100, 76);

export default function Emergency() {
  const { session } = useAuth();
  const { data: profile, isLoading: profileLoading } = useProfile(session?.user?.id);
  const { 
    isRationaleVisible, 
    setIsRationaleVisible, 
    requestPermission, 
    checkPermissionStatus 
  } = usePermissions();

  const sharingInFlight = useRef(false);
  const [isSharing, setIsSharing] = useState(false);
  const permissionRequestInFlight = useRef(false);

  const executeLocationSharing = async () => {
    if (sharingInFlight.current) return;
    if (!session?.user?.id || !profile || profile.id !== session.user.id) {
      Alert.alert('Account required', 'Please sign in again before sharing your location.');
      return;
    }

    sharingInFlight.current = true;
    try {
      const result: EmergencyLocationShareResult = await shareEmergencyLocation(profile, session.user.id);
      if (result.success) {
        Alert.alert(
          'Location shared',
          result.address
            ? `Your emergency location was saved for the support team.\n\n${result.address}`
            : 'Your emergency location was saved for the support team.',
        );
      } else if (result.reason === 'ACCOUNT_CHANGED') {
        Alert.alert('Account changed', 'Please sign in again before sharing your location.');
      } else if (result.reason === 'PERMISSION_DENIED') {
        Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      } else if (result.reason === 'INVALID_LOCATION' || result.reason === 'LOCATION_UNAVAILABLE') {
        Alert.alert('Location unavailable', 'Turn on your phone location and try again. Emergency helplines are still available below.');
      } else {
        Alert.alert('Sharing failed', 'Your location was not confirmed as saved. Please try again or use an emergency helpline.');
      }
    } finally {
      sharingInFlight.current = false;
    }
  };

  const handleShareLocation = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    if (!session?.user?.id || !profile || !isEmergencyLocationOwner(session.user.id, profile.id, session.user.id)) {
      Alert.alert(
        profileLoading ? 'Please wait' : 'Account required',
        profileLoading
          ? 'Your account is still loading. Try again in a moment.'
          : 'Please sign in again before sharing your location.',
      );
      return;
    }
    permissionRequestInFlight.current = true;
    setIsSharing(true);
    try {
      const { status, canAskAgain } = await checkPermissionStatus('location');
      if (status !== 'granted' && !canAskAgain) {
        Alert.alert(
          'Location permission is off',
          'Open phone Settings, Apps, Calm Space, Permissions and allow Location. Emergency helplines below still work.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
          ],
        );
      } else if (status !== 'granted') {
        setIsRationaleVisible(true);
      } else {
        await executeLocationSharing();
      }
    } catch {
      Alert.alert('Location unavailable', 'Please try again. Emergency helplines remain available.');
    } finally {
      permissionRequestInFlight.current = false;
      setIsSharing(false);
    }
  };

  const onRationaleConfirm = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    permissionRequestInFlight.current = true;
    setIsSharing(true);
    setIsRationaleVisible(false);
    try {
      const granted = await requestPermission('location');
      if (granted) {
        await executeLocationSharing();
      } else {
        Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      }
    } catch {
      Alert.alert('Location unavailable', 'Please try again. Emergency helplines remain available.');
    } finally {
      permissionRequestInFlight.current = false;
      setIsSharing(false);
    }
  };

  return (
    <View style={styles.container}>
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
    <ScrollView style={styles.scroll} contentContainerStyle={styles.contentContainer}>

      {/* Title */}
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Emergency Support</Text>

      {/* Crisis numbers first: 112, Tele-MANAS, KIRAN */}
      <CrisisHelplines />

      {/* Share Location Button */}
      <TouchableOpacity
        onPress={handleShareLocation}
        style={[styles.shareLocationButton, isSharing && { opacity: 0.6 }]}
        disabled={isSharing}
        accessibilityRole="button"
        accessibilityState={{ disabled: isSharing, busy: isSharing }}
      >
        <Ionicons name="location-outline" size={20} color="#5B4BC4" />
        <Text style={[styles.shareLocationButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSharing ? 'Sharing...' : 'Share My Location'}</Text>
        <Text style={styles.buttonDescription}>Send your location to the support team</Text>
      </TouchableOpacity>

      {/* Emergency Hotline */}
      <TouchableOpacity
        onPress={() => { void callHelpline('tel:102'); }}
        style={styles.hotlineButton}
        accessibilityRole="button"
        accessibilityLabel="Call emergency hotline 102"
      >
        <Ionicons name="call-outline" size={20} color="#5B4BC4" />
        <Text style={[styles.hotlineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Emergency Hotline: 102</Text>
        <Text style={styles.buttonDescription}>24/7 Emergency services</Text>
      </TouchableOpacity>

      {/* Mental Health Helplines */}
      <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mental Health Helplines</Text>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:9999666555'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Vandrevala Foundation</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>9999666555</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>24x7 | 7 days a week</Text>
        <Text style={styles.helplineNote}>WhatsApp chat support available</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:14416'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Tele MANAS</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>14416</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>24/7 | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:1800120820050'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>MPower Minds</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>1800-120-820050</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>24 hours | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918376804102'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Fortis</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-8376804102</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>24 hours | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:7893078930'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>1Life Suicide Prevention & Crisis Support</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>7893078930</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>5am to 12am | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:8448844845'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Voice That Cares (VTC)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>8448-8448-45</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>9am-9pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+919922001122'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Connecting Trust Distress Helpline</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-9922001122</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12:00 PM - 08:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+919922004305'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Connecting Trust Distress Helpline (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-9922004305</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12:00 PM - 08:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918142020033'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Roshni Trust</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91 8142020033</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>11:00 AM - 9:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918142020044'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Roshni Trust (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91 8142020044</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>11:00 AM - 9:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+919163940404'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Lifeline</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-9163940404</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>10:00 AM - 10:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+919088030303'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Lifeline (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-9088030303</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>10:00 AM - 10:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918686139139'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mann Talks</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-8686139139</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>9:00 AM - 8:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918023655557'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Arpita Foundation</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91 80 23655557</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>7:00 AM - 09:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+918023656667'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Arpita Foundation (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91 80 23656667</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>7:00 AM - 09:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:9375493754'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Speak2Us</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>9375493754</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>9am-6pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:01141198666'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Sangath</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>011-41198666</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>10:00 AM - 6:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:8655486966'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Ankahee Helpline</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>8655486966</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>4pm-10pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:01123389090'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Sumaitri</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>011-23389090</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12:30 PM - 5:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+919315767849'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Sumaitri (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-9315767849</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12:30 PM - 5:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:02225521111'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>iCALL</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>022-25521111</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>10 AM - 8 PM | Monday to Saturday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:7887889882'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Muktaa Helpline</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>788-788-9882</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12-8 PM | Monday-Saturday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:08069267931'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Muktaa Helpline (2)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>080-69267931</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>12-8 PM | Monday-Saturday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+917676602602'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Parivarthan</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-7676602602</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>1:00 PM - 10:00 PM | Monday to Friday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => { void callHelpline('tel:+916361612525'); }}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={[styles.helplineButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>COOJ Mental Health Foundation (COOJ)</Text>
        <Text style={[styles.helplineNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+91-6361612525</Text>
        <Text style={[styles.helplineTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>01:00 PM - 07:00 PM | Monday to Friday</Text>
      </TouchableOpacity>
    </ScrollView>

      <PanelTabBar panel="expert" active="sos" />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={onRationaleConfirm}
        onCancel={() => setIsRationaleVisible(false)}
        title="Location Access Required"
        description="In an emergency, your exact location helps the support team reach you. It is shared only when you tap Share My Location. We never track your location in the background."
        iconName="pin"
        buttonText="Allow Location Access"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scroll: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    alignItems: 'center',
    paddingTop: CONTENT_TOP_PADDING,
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  backButton: {
    position: 'absolute',
    top: BACK_TOP,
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
    borderColor: '#D9CFF5',
  },
  backButtonText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: 'bold',
  },
  title: {
    color: '#5B4BC4',
    fontSize: 32,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
    textShadowColor: 'rgba(0,0,0,0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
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
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    alignItems: 'center',
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    borderWidth: 2,
    borderColor: '#D9CFF5',
  },
  shareLocationButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  shareLocationButtonText: {
    color: '#5B4BC4',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  hotlineButton: {
    marginBottom: 20,
    padding: 20,
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    alignItems: 'center',
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    borderWidth: 2,
    borderColor: '#D9CFF5',
  },
  hotlineButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  hotlineButtonText: {
    color: '#5B4BC4',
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
    color: '#5B4BC4',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 15,
    textShadowColor: 'rgba(0,0,0,0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  helplineButton: {
    marginBottom: 15,
    padding: 15,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  helplineButtonText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  helplineNumber: {
    color: '#5B4BC4',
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
    color: '#2F6B45',
    fontSize: 12,
    textAlign: 'center',
    fontStyle: 'italic',
  },
});
