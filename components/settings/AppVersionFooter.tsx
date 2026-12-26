import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PUSH_STATUS_KEY } from '@/lib/notificationService';
import { currentAppVersion } from '@/lib/appUpdate';

// Settings ke sabse neeche grey version: kaun sa version chal raha hai,
// ek nazar mein saaf dikhe. Student/Peer, Expert aur Admin teeno
// Settings yahi footer use karte hain, taaki har panel mein ek jaisa rahe.
export function AppVersionFooter() {
  const version = currentAppVersion();
  const [pushStatus, setPushStatus] = useState('Notifications setup pending');
  useEffect(() => {
    let alive = true;
    const read = () => {
      AsyncStorage.getItem(PUSH_STATUS_KEY)
        .then((value) => { if (alive && value) setPushStatus(value); })
        .catch(() => undefined);
    };
    read();
    // Registration Settings khulne ke baad poora ho sakta hai;
    // haalat bina page band-khole dikh jaye isliye dobara padho.
    const timer = setInterval(read, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  return (
    <View>
    <Text
      style={styles.version}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.55}
      maxFontSizeMultiplier={1.15}
      accessibilityLabel={`App version ${version.name}, build ${version.code}`}
    >
      {`Version ${version.name} (${version.code})`}
    </Text>
    <Text style={styles.push} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
      {pushStatus}
    </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  push: { textAlign: 'center', fontSize: 12, color: '#8A84A3', marginBottom: 8 },
  version: {
    marginTop: 20,
    marginBottom: 8,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '500',
    color: '#8A84A3',
  },
});
