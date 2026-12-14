import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Alert, AppState, Modal, ScrollView, StatusBar, Text, TouchableOpacity, View } from 'react-native';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function ToolkitMovement() {
  const router = useRouter();

  // Shake It Out State
  const [showShakeOut, setShowShakeOut] = useState(false);
  const [shakeStep, setShakeStep] = useState(0);
  const [shakeTimer, setShakeTimer] = useState(10);
  const [isShaking, setIsShaking] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));

  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  // Pause the shake countdown while backgrounded.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  // Dance and Movement Art State
  const [showDanceArt, setShowDanceArt] = useState(false);

  // Videos removed per request — showing instructions instead

  // Shake it out steps
  const shakeSteps = [
    { name: 'Shake Your Hands', duration: 10, instruction: 'Shake your hands vigorously! Let all the tension go!' },
    { name: 'Shake Your Feet', duration: 10, instruction: 'Now shake your feet! Feel the energy moving!' },
    { name: 'Shake Your Whole Body', duration: 30, instruction: 'Shake everything! Jump, wiggle, be silly! Let it all out!' },
    { name: 'Deep Breath & Stillness', duration: 10, instruction: 'Stop and take three deep breaths. Notice how alive you feel!' }
  ];

  // Shake timer effect
  useEffect(() => {
    if (!isScreenFocused || !isAppActive || !showShakeOut) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (isShaking && shakeTimer > 0) {
      timer = setTimeout(() => {
        setShakeTimer((prev) => prev - 1);
      }, 1000);
    } else if (isShaking && shakeTimer === 0) {
      // Move to next shake step
      if (shakeStep < shakeSteps.length - 1) {
        setShakeStep((prev) => prev + 1);
        setShakeTimer(shakeSteps[shakeStep + 1]?.duration || 10);
      } else {
        setIsShaking(false);
        Alert.alert('Complete!', 'How does your body feel now? More alive? More relaxed?');
      }
    }
    return () => { if (timer) clearTimeout(timer); };
  }, [isShaking, shakeTimer, shakeStep, isScreenFocused, isAppActive, showShakeOut]);

  const resetStates = () => {
    setShakeStep(0);
    setShakeTimer(10);
    setIsShaking(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#e8f5e8' }}>
      {/* Header */}
      <View style={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 20, backgroundColor: '#27ae60' }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginBottom: 15, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }} accessibilityRole="button" accessibilityLabel="Go back">
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: 'bold' }} numberOfLines={1}>← Back</Text>
        </TouchableOpacity>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>Movement Exercise</Text>
        <Text style={{ color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 5 }}>Connect with your body through movement</Text>
      </View>

      {/* Content */}
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 32, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <View style={{ paddingVertical: 20 }}>
          {/* Dance and Movement Art */}
          <TouchableOpacity
            style={{ backgroundColor: '#9b59b6', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowDanceArt(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Dance and Movement Art</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Express yourself through creative movement</Text>
          </TouchableOpacity>

          {/* Shake It Out */}
          <TouchableOpacity
            style={{ backgroundColor: '#e74c3c', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowShakeOut(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Shake It Out!</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>60 seconds of energizing movement</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Shake It Out Modal */}
      <Modal visible={showShakeOut} animationType="slide" transparent={true} onRequestClose={() => { setShowShakeOut(false); setIsShaking(false); resetStates(); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 30, width: '90%', maxWidth: 560, maxHeight: '100%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#2c3e50' }}>Shake It Out!</Text>

            <Text style={{ fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 15, color: '#e74c3c' }}>
              {shakeSteps[shakeStep]?.name}
            </Text>

            <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 20, color: '#2c3e50', lineHeight: 24 }}>
              {shakeSteps[shakeStep]?.instruction}
            </Text>

            {isShaking && (
              <View style={{ alignItems: 'center', marginBottom: 20 }}>
                <Text style={{ fontSize: 48, fontWeight: 'bold', color: '#e74c3c' }}>{shakeTimer}</Text>
                <Text style={{ fontSize: 16, color: '#2c3e50' }}>seconds remaining</Text>
              </View>
            )}

            <View style={{ flexDirection: 'row', justifyContent: 'space-around', flexWrap: 'wrap', gap: 12 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#95a5a6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  setShowShakeOut(false);
                  setIsShaking(false);
                  resetStates();
                }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={{ backgroundColor: isShaking ? '#e74c3c' : '#2ecc71', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  if (isShaking) {
                    setIsShaking(false);
                  } else {
                    setIsShaking(true);
                    setShakeStep(0);
                    setShakeTimer(shakeSteps[0].duration);
                  }
                }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>{isShaking ? 'Stop' : 'Start Shaking!'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dance and Movement Art Modal */}
      <Modal visible={showDanceArt} animationType="slide" transparent={true} onRequestClose={() => setShowDanceArt(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 30, width: '90%', maxWidth: 560, maxHeight: '100%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#2c3e50' }}>Dance and Movement Art</Text>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 4 }}>
              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#9b59b6' }}>Movement Exercise 1</Text>
                <Text style={{ color: '#333' }}>Guided movement prompt: Stand up, shake out your arms and legs, and move to your breath for 1 minute. Follow the steps in "Shake It Out" for structure.</Text>
              </View>

              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#9b59b6' }}>Movement Exercise 2</Text>
                <Text style={{ color: '#333' }}>Creative movement prompt: Put on your favorite song and move freely for 2–3 minutes. Focus on how your body feels as you explore different shapes and levels.</Text>
              </View>

              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#9b59b6' }}>Movement Exercise 3</Text>
                <Text style={{ color: '#333' }}>Cool down: Slow your movements, take three deep breaths, and notice any changes in your energy or mood.</Text>
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 20 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#95a5a6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  setShowDanceArt(false);
                }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
