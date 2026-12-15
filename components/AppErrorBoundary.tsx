import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { logger } from '@/lib/logger';

interface Props {
  children: React.ReactNode;
  /** Called when the user taps the recovery button (e.g. close a modal). */
  onRecover?: () => void;
  recoverLabel?: string;
}

interface State { failed: boolean }

/**
 * Last line of defence: a render crash must show a calm recovery
 * screen, never a black/white blank page.
 */
export default class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    logger.error('Screen crashed, showing recovery', error?.message);
  }

  private recover = () => {
    this.setState({ failed: false });
    this.props.onRecover?.();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.wrap}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.body}>
          This screen could not be shown. Please go back and try again.
        </Text>
        <TouchableOpacity
          style={styles.button}
          onPress={this.recover}
          accessibilityRole="button"
          accessibilityLabel={this.props.recoverLabel ?? 'Go back'}
        >
          <Text style={styles.buttonText}>{this.props.recoverLabel ?? 'Go back'}</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  title: { fontSize: 20, fontWeight: 'bold', color: Colors.text, marginBottom: 10, textAlign: 'center' },
  body: { fontSize: 15, color: Colors.textSecondary, textAlign: 'center', marginBottom: 22 },
  button: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 30,
    minHeight: 50,
    justifyContent: 'center',
  },
  buttonText: { color: Colors.white, fontWeight: 'bold', fontSize: 15 },
});
