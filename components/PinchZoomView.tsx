import { type ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS, useAnimatedStyle, useSharedValue,
} from 'react-native-reanimated';

// Pinch zoom UI thread par chalta hai: purana JS zoomable view har
// frame JavaScript me transform ginata tha, isliye Doodle drawing
// aur Mandala zoom dono atak rahe the (Varun, 22 Dec 2026). Ek
// ungli ke touch neeche wale canvas ko hi jate hain, do ungli se
// zoom aur pan hota hai.
export function PinchZoomView({
  children,
  maxZoom = 5.5,
  onZoomEnd,
}: {
  children: ReactNode;
  maxZoom?: number;
  onZoomEnd?: (zoom: number) => void;
}) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = Math.min(maxZoom, Math.max(1, savedScale.value * event.scale));
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      if (scale.value <= 1) {
        tx.value = 0;
        ty.value = 0;
        savedTx.value = 0;
        savedTy.value = 0;
      }
      if (onZoomEnd) runOnJS(onZoomEnd)(scale.value);
    });

  const pan = Gesture.Pan()
    .minPointers(2)
    .maxPointers(2)
    .onUpdate((event) => {
      if (scale.value <= 1) return;
      const limit = 220 * (scale.value - 1);
      tx.value = Math.min(limit, Math.max(-limit, savedTx.value + event.translationX));
      ty.value = Math.min(limit, Math.max(-limit, savedTy.value + event.translationY));
    })
    .onEnd(() => {
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const style = useAnimatedStyle(() => ({
    flex: 1,
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)}>
      <Animated.View style={style}>{children}</Animated.View>
    </GestureDetector>
  );
}
