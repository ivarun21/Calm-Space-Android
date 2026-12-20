import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Alert } from '@/lib/appAlert';
import {
  currentAppVersion,
  fetchAppVersionConfig,
  saveAppVersionConfig,
  validateAppVersionInput,
} from '@/lib/appUpdate';

// Play Store update setting from the admin panel: raising the
// latest version code shows an update banner in older apps, and
// raising the minimum version stops older apps on a force-update
// screen. Until the database setup (app_version table) is live,
// this section clearly says the setting cannot be saved yet.
export function AppVersionSettingsSection() {
  const current = currentAppVersion();
  const [latest, setLatest] = useState(String(current.code));
  const [minimum, setMinimum] = useState(String(current.code));
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tableReady, setTableReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const config = await fetchAppVersionConfig();
      if (cancelled) return;
      if (config) {
        setLatest(String(config.latestVersionCode));
        setMinimum(String(config.minSupportedVersionCode));
        setMessage(config.updateMessage ?? '');
        setTableReady(true);
      } else {
        setTableReady(false);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    const validated = validateAppVersionInput({
      latestVersionCode: latest,
      minSupportedVersionCode: minimum,
      updateMessage: message,
      currentVersionCode: current.code,
    });
    if (!validated.ok) {
      Alert.alert('App Update Setting', validated.message);
      return;
    }
    setSaving(true);
    try {
      const result = await saveAppVersionConfig(validated.config);
      if (result.ok) {
        setTableReady(true);
        setLatest(String(result.config.latestVersionCode));
        setMinimum(String(result.config.minSupportedVersionCode));
        setMessage(result.config.updateMessage ?? '');
        Alert.alert('App Update Setting', 'Setting saved. Older apps will now see the update message.');
      } else {
        Alert.alert('App Update Setting', result.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>App Update Setting</Text>
      <Text style={styles.help}>
        This phone is on version {current.name} (code {current.code}). After a new version
        reaches the Play Store, set the latest and minimum codes both to the new code to make
        the update compulsory: older apps will stop and only show Update Now. Later, raise
        only the latest code for a normal update banner, and raise the minimum again when an
        old version must stop.
      </Text>
      {loading ? (
        <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading app update setting" />
      ) : (
        <>
          {tableReady === false ? (
            <Text style={styles.note}>
              The database setup is not live yet, so this setting cannot be saved right now.
              Once it is live, it can be set from here.
            </Text>
          ) : null}
          <Text style={styles.label}>Latest version code</Text>
          <TextInput
            value={latest}
            onChangeText={(text) => setLatest(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="21"
            accessibilityLabel="Latest version code"
            style={styles.input}
          />
          <Text style={styles.label}>Minimum version code</Text>
          <TextInput
            value={minimum}
            onChangeText={(text) => setMinimum(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="21"
            accessibilityLabel="Minimum version code"
            style={styles.input}
          />
          <Text style={styles.label}>Update message (optional)</Text>
          <TextInput
            value={message}
            onChangeText={(text) => setMessage(text.slice(0, 300))}
            placeholder="A new version is available. Please update."
            accessibilityLabel="Update message"
            multiline
            style={[styles.input, styles.messageInput]}
          />
          <TouchableOpacity activeOpacity={0.85}
            onPress={() => { void save(); }}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Save app update setting"
            style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          >
            <Text style={styles.saveButtonText}>{saving ? 'Saving...' : 'Save Setting'}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F7F0FE',
    borderRadius: 26,
    padding: 18,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  title: { color: '#171233', fontSize: 17, fontWeight: 'bold', marginBottom: 6 },
  help: { color: '#4B4560', fontSize: 13, lineHeight: 19, marginBottom: 12 },
  note: {
    color: '#C2610C',
    backgroundColor: '#FDEBD7',
    borderRadius: 18,
    padding: 10,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
    overflow: 'hidden',
  },
  label: { color: '#171233', fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#D9CFF5',
    borderRadius: 20,
    backgroundColor: '#F7F0FE',
    color: '#171233',
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 14,
    minHeight: 48,
  },
  messageInput: { minHeight: 72, textAlignVertical: 'top' },
  saveButton: {
    backgroundColor: '#2E6BD8',
    borderRadius: 999,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: 'bold' },
});
