import React, { useState } from 'react';
import { View } from 'react-native';

/**
 * Tab ek baar khul jaye to use zinda rakho, band mat karo.
 * Pehle tab badalte hi purani screen poori unmount ho jati thi,
 * isliye wapas aane par sab kuch dobara banta tha, data dobara
 * load hota tha aur scroll bhi upar chala jata tha — wahi
 * atakna lagta tha. Ab khuli hui tab sirf chhupti hai, isliye
 * wapas aate hi turant waisi ki waisi dikhti hai. Jo tab kabhi
 * khuli hi nahi, woh banti bhi nahi, taaki pehla khulna halka
 * rahe.
 */
export function KeepAliveTab({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  const [visited, setVisited] = useState(active);

  if (active && !visited) setVisited(true);

  if (!visited && !active) return null;

  return (
    <View
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: active ? 'flex' : 'none', opacity: active ? 1 : 0, zIndex: active ? 1 : 0, elevation: active ? 1 : 0 }}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </View>
  );
}
