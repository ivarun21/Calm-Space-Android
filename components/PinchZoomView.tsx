import { type ReactNode, useMemo, useRef } from 'react';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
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
  drawGesture,
}: {
  children: ReactNode;
  maxZoom?: number;
  onZoomEnd?: (zoom: number) => void;
  // Ek ungli wala draw gesture yahin jodo: alag nested
  // GestureDetector pehli baar screen khulne par touch pakadta hi
  // nahi tha, back jaakar dobara kholne par chalta tha
  // (Varun, 25 Dec 2026). Ek hi detector me draw + zoom + pan
  // simultaneous chalenge.
  drawGesture?: GestureType;
}) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  const onZoomEndRef = useRef(onZoomEnd);
  onZoomEndRef.current = onZoomEnd;

  // Gesture ek hi baar banein: har render par naye gesture banne se
  // native touch handler dobara lagta tha aur neeche wale canvas
  // ka cursor der se chalta tha (Varun, 25 Dec 2026).
  const gesture = useMemo(() => {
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
      if (onZoomEndRef.current) runOnJS(onZoomEndRef.current)(scale.value);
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

  return drawGesture
    ? Gesture.Simultaneous(drawGesture, pinch, pan)
    : Gesture.Simultaneous(pinch, pan);
  }, [maxZoom, scale, savedScale, tx, ty, savedTx, savedTy, drawGesture]);

  const style = useAnimatedStyle(() => ({
    flex: 1,
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={style}>{children}</Animated.View>
    </GestureDetector>
  );
}
