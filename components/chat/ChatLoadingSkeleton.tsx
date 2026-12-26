import React from 'react';
import { StyleSheet, View } from 'react-native';

// Static skeleton: chat load hote time khaali screen ya
// "No messages" ki jagah ye dikhta hai. Pulse animation
// bilkul nahi hai — pehle pulse wali native layer chats aane ke
// baad bhi list ke upar ghost bankar reh jati thi (26 Dec).
// Plain View unmount hote hi poori tarah hat jata hai.
export function ChatLoadingSkeleton({ variant = 'chat' }: { variant?: 'chat' | 'inbox' }) {

  const rows = variant === 'inbox'
    ? [0, 1, 2, 3, 4]
    : [0, 1, 2, 3];

  return (
    <View
      style={styles.wrap}
      accessibilityLabel="Loading messages"
      accessibilityRole="progressbar"
    >
      {rows.map((row) => (
        <View
          key={row}
          style={[
            styles.row,
            variant === 'chat' && row % 2 === 1 ? styles.rowRight : null,
          ]}
        >
          {variant === 'inbox' ? <View style={styles.avatar} /> : null}
          <View style={[styles.bubble, { width: `${52 + ((row * 13) % 30)}%` }]}>
            <View style={[styles.line, styles.lineWide]} />
            <View style={[styles.line, styles.lineShort]} />
          </View>
        </View>
      ))}
    </View>
  );
}

// Messages aate hi turant saaf dikhte hain. Fade se purani
// screen ghuli hui lagti thi, wohi ghost wali dikkat hai.
export function ChatFadeIn({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
    paddingVertical: 20,
    gap: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    opacity: 0.65,
  },
  rowRight: {
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E2D5F0',
  },
  bubble: {
    borderRadius: 16,
    backgroundColor: '#EFE6FA',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 7,
  },
  line: {
    height: 10,
    borderRadius: 5,
    backgroundColor: '#C3A6E8',
  },
  lineWide: {
    width: '88%',
  },
  lineShort: {
    width: '55%',
  },
});
