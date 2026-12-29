import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { currentAppVersion, readEffectiveAppVersion } from '@/lib/appUpdate';

// Settings ke sabse neeche grey version: kaun sa version chal raha hai,
// ek nazar mein saaf dikhe. Student/Peer, Expert aur Admin teeno
// Settings yahi footer use karte hain, taaki har panel mein ek jaisa rahe.
export function AppVersionFooter() {
  const [version, setVersion] = useState(currentAppVersion);
  useEffect(() => { void readEffectiveAppVersion().then(setVersion); }, []);
  return (
    <Text
      style={styles.version}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.55}
      maxFontSizeMultiplier={1.15}
      accessibilityLabel={version.code > 0 ? `App version ${version.name}, build ${version.code}` : 'App version'}
    >
      {version.code > 0 ? `Version ${version.name} (${version.code})` : version.name ? `Version ${version.name}` : 'Version'}
    </Text>
  );
}

const styles = StyleSheet.create({
  version: {
    marginTop: 20,
    marginBottom: 8,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '500',
    color: '#8A84A3',
  },
});
