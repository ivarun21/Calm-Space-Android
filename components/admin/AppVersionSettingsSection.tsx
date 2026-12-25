import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AutoRetry } from '@/components/AutoRetry';
import { Alert } from '@/lib/appAlert';
import {
  currentAppVersion,
  fetchAppVersionConfig,
  readCachedAppVersionConfig,
  saveAppVersionConfig,
  validateAppVersionInput,
} from '@/lib/appUpdate';

// Plain timeout so saving cannot stay stuck on "Saving...".
const withTimeout = <T,>(request: PromiseLike<T>, ms = 20000): Promise<T> =>
  Promise.race([
    Promise.resolve(request),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

// Play Store update setting from the admin panel: raising the
// latest version code shows an update banner in older apps, and
// raising the minimum version stops older apps on an Update Now
// screen. If no saved setting can be loaded, this section says so
// plainly without guessing why.
export function AppVersionSettingsSection() {
  const current = currentAppVersion();
  const [latest, setLatest] = useState(String(current.code));
  const [minimum, setMinimum] = useState(String(current.code));
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 'ready' = a saved setting loaded, 'empty' = none came back,
  // 'error' = loading failed. Empty and error are kept apart so
  // an offline phone is never told the setup is not live.
  const [loadState, setLoadState] = useState<'ready' | 'empty' | 'error' | null>(null);
  // Last saved values, so lowering either code can be warned about.
  const [saved, setSaved] = useState<{ latest: number; minimum: number } | null>(null);

  const applyConfig = useCallback(
    (config: Awaited<ReturnType<typeof fetchAppVersionConfig>>) => {
      if (config) {
        setLatest(String(config.latestVersionCode));
        setMinimum(String(config.minSupportedVersionCode));
        setMessage(config.updateMessage ?? '');
        setSaved({
          latest: config.latestVersionCode,
          minimum: config.minSupportedVersionCode,
        });
        setLoadState('ready');
      } else {
        setLoadState('empty');
      }
    }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      applyConfig(await withTimeout(fetchAppVersionConfig()));
    } catch {
      setLoadState('error');
    } finally {
      setLoading(false);
    }
  }, [applyConfig]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const cached = await readCachedAppVersionConfig();
        if (alive && cached) { applyConfig(cached); setLoading(false); }
        const config = await withTimeout(fetchAppVersionConfig());
        if (alive) applyConfig(config);
      } catch {
        if (alive) setLoadState('error');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [applyConfig]);

  const doSave = async (
    config: Parameters<typeof saveAppVersionConfig>[0],
  ) => {
    setSaving(true);
    try {
      const result = await withTimeout(saveAppVersionConfig(config));
      if (result.ok) {
        const savedLatest = result.config.latestVersionCode;
        const savedMinimum = result.config.minSupportedVersionCode;
        setLoadState('ready');
        setSaved({ latest: savedLatest, minimum: savedMinimum });
        setLatest(String(savedLatest));
        setMinimum(String(savedMinimum));
        setMessage(result.config.updateMessage ?? '');
        Alert.alert('App Update Setting',
          savedLatest === savedMinimum
            ? `Setting saved. Apps below code ${savedMinimum} will stop and only show Update Now.`
            : `Setting saved. Apps below code ${savedMinimum} will stop and only show Update Now. Apps below code ${savedLatest} will see the update message.`);
      } else {
        Alert.alert('App Update Setting', result.message);
      }
    } catch {
      Alert.alert('App Update Setting',
        'Saving took too long or the connection failed, so it is not clear whether the setting saved. Check your connection, reopen this section to see the saved values, and only then try again if needed.');
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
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
    const nextLatest = validated.config.latestVersionCode;
    const nextMinimum = validated.config.minSupportedVersionCode;
    const lines = [
      `Latest version code: ${nextLatest}`,
      `Minimum version code: ${nextMinimum}`,
      '',
      `Apps below code ${nextMinimum} will stop and only show Update Now.`,
      nextLatest === nextMinimum
        ? 'The update will be compulsory for every older app.'
        : `Apps below code ${nextLatest} will see the update message.`,
    ];
    if (saved && nextLatest < saved.latest) {
      lines.push('', `Warning: the latest code is being lowered from ${saved.latest} to ${nextLatest}.`);
    }
    if (saved && nextMinimum < saved.minimum) {
      lines.push('', `Warning: the minimum code is being lowered from ${saved.minimum} to ${nextMinimum}, so some older apps that were stopped will open again.`);
    }
    Alert.alert('Save app update setting?', lines.join('\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save', onPress: () => { void doSave(validated.config); } },
    ]);
  };

  return (
    <View style={styles.card}>
      <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>App Update Setting</Text>
      {loading ? (
        null
      ) : (
        <>
          {loadState === 'error' ? (
            <>
              <Text style={styles.note}>
                The saved setting could not be loaded. This may be a
                connection problem. The values below may not be the
                saved ones, so please retry before saving.
              </Text>
              <AutoRetry onRetry={() => { void loadConfig(); }} />
            </>
          ) : loadState === 'empty' ? (
            <Text style={styles.note}>
              No saved setting could be loaded. It may not be set up
              yet, or there may be a connection problem. You can
              still try saving below; if saving fails, check your
              connection and try again.
            </Text>
          ) : null}
          <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Latest version code</Text>
          <TextInput
            value={latest}
            onChangeText={(text) => setLatest(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="21"
            editable={!saving}
            accessibilityLabel="Latest version code"
            accessibilityState={{ disabled: saving }}
            style={[styles.input, saving && { opacity: 0.6 }]}
          />
          <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Minimum version code</Text>
          <TextInput
            value={minimum}
            onChangeText={(text) => setMinimum(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="21"
            editable={!saving}
            accessibilityLabel="Minimum version code"
            accessibilityState={{ disabled: saving }}
            style={[styles.input, saving && { opacity: 0.6 }]}
          />
          <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Update message (optional)</Text>
          <TextInput
            value={message}
            onChangeText={(text) => setMessage(text.slice(0, 300))}
            placeholder="A new version is available. Please update."
            editable={!saving}
            accessibilityLabel="Update message"
            accessibilityState={{ disabled: saving }}
            multiline
            style={[styles.input, styles.messageInput, saving && { opacity: 0.6 }]}
          />
          <TouchableOpacity activeOpacity={0.85}
            onPress={save}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Save app update setting"
            accessibilityState={{ disabled: saving, busy: saving }}
            style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          >
            <Text style={[styles.saveButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{saving ? 'Saving...' : 'Save Setting'}</Text>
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
