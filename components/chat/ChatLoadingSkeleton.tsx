import React from 'react';
import { View } from 'react-native';

// Koi loading nahi dikhti (Varun, 26 Dec): pehle yahan spinner aur
// loading text aata tha, jo chats/empty state ke upar
// ghost bankar overlap ho jata tha — Student, Peer, Expert, Admin
// sab panels mein. Ab load ke time sirf khaali jagah hai; load pura
// hote hi chats ya empty state seedha aa jata hai. Loading hai hi
// nahi, to overlapping ho hi nahi sakti.
export function ChatLoading(_props: { variant?: 'chat' | 'inbox' }) {
  return <View style={{ flex: 1, backgroundColor: 'transparent' }} />;
}

// Messages aate hi turant saaf dikhte hain, koi fade nahi.
export function ChatFadeIn({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1 }}>{children}</View>;
}
