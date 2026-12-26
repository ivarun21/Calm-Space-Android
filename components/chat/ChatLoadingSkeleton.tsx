import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

// Plain loading: pehle yahan chat jaisi nakli rows (skeleton) banti
// thi. Chats aa jane ke baad bhi woh rows list ke upar ghost bankar
// reh jati thi — Student, Expert, Admin sab panels mein (26 Dec).
// Ab sirf spinner + text hai, nakli rows bilkul nahi, isliye
// overlapping ho hi nahi sakti.
export function ChatLoading({ variant = 'chat' }: { variant?: 'chat' | 'inbox' }) {
  return (
    <View
      style={styles.wrap}
      accessibilityLabel="Loading messages"
      accessibilityRole="progressbar"
    >
      <ActivityIndicator size="large" color="#5B4BC4" />
      <Text style={styles.text}>
        {variant === 'inbox' ? 'Loading chats...' : 'Loading messages...'}
      </Text>
    </View>
  );
}

// Messages aate hi turant saaf dikhte hain, koi fade nahi.
export function ChatFadeIn({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 48,
    gap: 12,
  },
  text: {
    fontSize: 15,
    color: '#4B4560',
    textAlign: 'center',
  },
});
