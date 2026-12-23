import React from 'react';
import { View } from 'react-native';

// Tab badalte hi nayi screen turant aur saaf dikhti hai.
// Koi fade/slide nahi: wohi purani screen ka ghost aur
// ladkhadahat banata tha (Varun, 23 Dec 2026). Animation sirf
// tab bubble ki hai, woh bhi chhoti aur tez, screen uska
// intezaar kabhi nahi karti.
export default function SmoothFadeIn({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  return <View style={[{ flex: 1, position: 'relative' }, style]}>{children}</View>;
}
