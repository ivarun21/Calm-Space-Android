import React from 'react';
import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';

// One background for the whole app, sampled from Varun's Home
// screenshot: lavender at the top, soft pink in the middle, cream at
// the bottom, with faint static circles. Static on purpose so old
// phones stay smooth; screens render transparent over this layer.
export default React.memo(function AppBackground() {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}
    >
      <LinearGradient
        colors={Colors.backgroundGradient}
        locations={Colors.backgroundGradientLocations}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      {/* Soft periwinkle glow behind the top of the screen */}
      <View
        style={{
          position: 'absolute',
          top: -190,
          left: '50%',
          marginLeft: -230,
          width: 460,
          height: 460,
          borderRadius: 230,
          backgroundColor: 'rgba(196, 198, 244, 0.35)',
        }}
      />
      {/* Faint cream circles near the bottom, as in the screenshot */}
      <View
        style={{
          position: 'absolute',
          bottom: 120,
          left: -40,
          width: 130,
          height: 130,
          borderRadius: 65,
          backgroundColor: 'rgba(246, 234, 210, 0.55)',
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 60,
          right: -30,
          width: 170,
          height: 170,
          borderRadius: 85,
          backgroundColor: 'rgba(243, 231, 199, 0.5)',
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 230,
          right: 40,
          width: 70,
          height: 70,
          borderRadius: 35,
          backgroundColor: 'rgba(238, 227, 233, 0.6)',
        }}
      />
    </View>
  );
});
