import React from 'react';
import { View } from 'react-native';

// Messages aate hi turant saaf dikhte hain, koi fade/loading nahi.
export function ChatFadeIn({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}
