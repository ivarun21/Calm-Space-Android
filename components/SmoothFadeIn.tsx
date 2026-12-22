import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

// Tab badalte hi nayi screen turant aur saaf dikhti hai.
// Opacity fade nahi hai, warna purani screen nayi ke upar
// ghuli hui dikhti hai. Sirf halka sa upar slide rehta hai.
export default function SmoothFadeIn({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 120,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress]);

  return (
    <Animated.View
      style={[
        { flex: 1 },
        style,
        {
          transform: [{
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [4, 0],
            }),
          }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
