import { topSafePadding } from '@/lib/topSafePadding';
import { recordAudit } from '@/lib/integrity';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { starBreathingPhase } from '@/lib/toolkitLogic';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { Asset } from 'expo-asset';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Animated, AppState, Easing, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BackButton } from '@/components/BackButton';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Polygon } from 'react-native-svg';

// Wind lines in the centre of the design's pale breathing circle.
const WindIcon: React.FC = () => (
  <Svg width={52} height={40} viewBox="0 0 52 40">
    <Path d="M5 14h24a6 6 0 1 0-6-6" fill="none" stroke="#171233" strokeWidth="3" strokeLinecap="round" />
    <Path d="M5 24h32a6 6 0 1 1-6 6" fill="none" stroke="#171233" strokeWidth="3" strokeLinecap="round" />
    <Path d="M5 34h15" fill="none" stroke="#171233" strokeWidth="3" strokeLinecap="round" />
  </Svg>
);

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Box Breathing Visual Guide component (imported from home page)
function BoxBreathingGuide({ duration = 4000, isActive = true }: { duration?: number; isActive?: boolean }) {
  // Scale a fixed-size square instead of animating width/height on the JS thread.
  const [scale] = useState(() => new Animated.Value(1));
  const [step, setStep] = useState(0);
  const phase = ['Inhale', 'Hold', 'Exhale', 'Hold'][step % 4];
  const [prevGuideKey, setPrevGuideKey] = useState(`${duration}|${isActive}`);
  if (`${duration}|${isActive}` !== prevGuideKey) {
    setPrevGuideKey(`${duration}|${isActive}`);
    if (isActive) setStep(0);
  }
  const animationRef = React.useRef<Animated.CompositeAnimation | null>(null);

  React.useEffect(() => {
    if (!isActive) return;
    // Restart from a known state on resume: the previous run may have
    // been stopped mid-phase with the square partly/fully expanded.
    scale.setValue(1);
    let isMounted = true;
    const phases = ['Inhale', 'Hold', 'Exhale', 'Hold'];
    let i = 0;
    let phaseTimeout: ReturnType<typeof setTimeout>;

    function animatePhase() {
      if (!isMounted) return;

      // Stop any existing animation
      if (animationRef.current) {
        animationRef.current.stop();
      }

      if (phases[i % 4] === 'Inhale') {
        animationRef.current = Animated.timing(scale, {
          toValue: 1.8,
          duration: duration,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease)
        });

        animationRef.current.start(({ finished }) => {
          if (finished && isMounted) {
            i++;
            setStep(i);
            animatePhase();
          }
        });
      } else if (phases[i % 4] === 'Exhale') {
        animationRef.current = Animated.timing(scale, {
          toValue: 1,
          duration: duration,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease)
        });

        animationRef.current.start(({ finished }) => {
          if (finished && isMounted) {
            i++;
            setStep(i);
            animatePhase();
          }
        });
      } else {
        // Clear any existing timeout
        if (phaseTimeout) {
          clearTimeout(phaseTimeout);
        }

        phaseTimeout = setTimeout(() => {
          if (isMounted) {
            i++;
            setStep(i);
            animatePhase();
          }
        }, duration);
      }
    }

    animatePhase();

    return () => {
      isMounted = false;

      // Stop any running animation on cleanup
      if (animationRef.current) {
        animationRef.current.stop();
      }

      // Clear any existing timeout
      if (phaseTimeout) {
        clearTimeout(phaseTimeout);
      }
    };
  }, [duration, scale, isActive]);

  return (
    <View style={{ alignItems: 'center', marginVertical: 8 }}>
      {/* Square 1.8 guna bada hota hai, isliye uski poori jagah
          pehle se rakhi hai: bada hokar text par nahi chadhta. */}
      <View style={{ width: 196, height: 196, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ position: 'absolute', width: 100, height: 100, transform: [{ scale }], borderRadius: 24, borderWidth: 4, borderColor: '#5B4BC4', backgroundColor: '#F7F0FE' }} />
        <Text style={{ color: '#171233', fontSize: 22, fontWeight: 'bold' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{phase}</Text>
      </View>
      <Text style={{ color: '#171233', marginTop: 4, fontSize: 16 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Box Breathing: 4-4-4-4</Text>
    </View>
  );
}

// Breath Pacers with Audio (imported from home page)
function BreathPacerWithAudio() {
  const [audioFiles, setAudioFiles] = useState<{ uri: string, name: string }[]>(() => {
    try {
      const uri = Asset.fromModule(require('@/assets/sounds/lofi.mp3')).uri;
      return uri ? [{ uri, name: 'Calm Lofi' }] : [];
    } catch {
      return [];
    }
  });
  const [currentTrack, setCurrentTrack] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showList, setShowList] = useState(false);
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const audioLoadingRef = React.useRef(false);
  const pickingRef = React.useRef(false);

  // Pause the selected soundtrack on route blur and app background.
  const pausePlayback = useCallback(() => {
    try {
      player.pause();
    } catch (error) {
      logger.warn('Unable to pause breathing audio:', error);
    }
    setIsPlaying(false);
    setCurrentTrack(null);
  }, [player]);

  useFocusEffect(
    useCallback(() => () => {
      pausePlayback();
    }, [pausePlayback])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') pausePlayback();
    });
    return () => subscription.remove();
  }, [pausePlayback]);

  const pickAudio = async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*' });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setAudioFiles(prev => [...prev, {
          uri: result.assets[0].uri,
          name: result.assets[0].name || `Track ${audioFiles.length + 1}`
        }]);
      }
    } catch (error) {
      logger.warn('Error picking audio:', error);
    } finally {
      pickingRef.current = false;
    }
  };

  const startAudio = (idx: number) => {
    if (audioLoadingRef.current || !audioFiles[idx]) return;
    audioLoadingRef.current = true;
    try {
      // SDK 55 player methods are synchronous; do not schedule playback after blur.
      player.pause();
      player.replace(audioFiles[idx].uri);
      player.play();
      setCurrentTrack(idx);
      setIsPlaying(true);
    } catch (error) {
      logger.warn('Error playing audio:', error);
      pausePlayback();
    } finally {
      audioLoadingRef.current = false;
    }
  };

  const stopAudio = () => {
    pausePlayback();
  };

  const [prevDidJustFinish, setPrevDidJustFinish] = useState(status.didJustFinish);
  if (status.didJustFinish !== prevDidJustFinish) {
    setPrevDidJustFinish(status.didJustFinish);
    if (status.didJustFinish) {
      setIsPlaying(false);
      setCurrentTrack(null);
    }
  }

  return (
    <View style={{ alignItems: 'center', marginVertical: 20 }}>
      <Text style={{ color: '#5B4BC4', fontSize: 16, marginTop: 8 }}>Upload and play your own soundtracks</Text>
      <View style={{ flexDirection: 'row', marginTop: 16 }}>
        <TouchableOpacity activeOpacity={0.85} onPress={pickAudio} style={{ marginHorizontal: 10, backgroundColor: '#5B4BC4', borderRadius: 26, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Add a soundtrack">
          <Ionicons name="add" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setShowList(!showList)} style={{ marginHorizontal: 10, backgroundColor: '#F7F0FE', borderRadius: 26, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={showList ? 'Hide soundtracks' : 'Show soundtracks'} accessibilityState={{ expanded: showList }}>
          <Ionicons name={showList ? 'chevron-up' : 'chevron-down'} size={20} color="#171233" />
        </TouchableOpacity>
      </View>
      {showList && (
        <View style={{ marginTop: 10, width: '100%', maxWidth: 320, backgroundColor: '#F7F0FE', borderRadius: 16, padding: 10, borderWidth: 1, borderColor: '#5B4BC4' }}>
          {audioFiles.length === 0 ? (
            <Text style={{ color: '#5B4BC4', textAlign: 'center' }}>No sounds added</Text>
          ) : (
            audioFiles.map((file, idx) => (
              <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ color: '#171233', flex: 1, minWidth: 0, marginRight: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{file.name}</Text>
                {isPlaying && currentTrack === idx ? (
                  <TouchableOpacity onPress={stopAudio} style={{ backgroundColor: '#C2436B', borderRadius: 16, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Stop ${file.name}`}>
                    <Text style={{ color: '#fff' }}>Stop</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity onPress={() => startAudio(idx)} style={{ backgroundColor: '#8B7AC8', borderRadius: 16, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Play ${file.name}`}>
                    <Text style={{ color: '#fff' }}>Play</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}const BREATHING_EXERCISES = [
  {
    id: 'box',
    title: ' Box Breathing',
    description: 'Inhale for 4, hold for 4, exhale for 4, hold for 4 (perfect for focus)',
    pattern: [
      { label: 'Inhale', duration: 4000 },
      { label: 'Hold', duration: 4000 },
      { label: 'Exhale', duration: 4000 },
      { label: 'Hold', duration: 4000 },
    ]
  },
  {
    id: '478',
    title: ' 4-7-8 Breathing',
    description: 'Inhale for 4, hold for 7, exhale for 8 (great for sleep and relaxation)',
    pattern: [
      { label: 'Inhale', duration: 4000 },
      { label: 'Hold', duration: 7000 },
      { label: 'Exhale', duration: 8000 },
    ]
  },
  {
    id: 'equal',
    title: ' Star Breathing',
    description: 'Inhale for 6, exhale for 6 (calming and balancing)',
    pattern: [
      { label: 'Inhale', duration: 6000 },
      { label: 'Exhale', duration: 6000 },
    ]
  }
];


// Customizable Breath Timer (imported from home page)
export default function ToolkitBreathing() {
  const router = useRouter();
  const [activeExercise, setActiveExercise] = useState<string | null>(null);
  const [phase, setPhase] = useState('Inhale');
  const [isRunning, setIsRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));

  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  // Pause breathing animations while backgrounded so phases do not desync.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  const isActive = isScreenFocused && isAppActive;

  // Elapsed counts only while running in the foreground: background
  // time must not inflate the session timer.
  useEffect(() => {
    if (!isRunning || !isActive) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [isRunning, isActive]);

  const [size] = useState(() => new Animated.Value(100));
  const [ballX] = useState(() => new Animated.Value(0));
  const [ballY] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let isMounted = true;
    let currentPhaseIndex = 0;
    let starStepCount = 0;
    let animationTimeout: ReturnType<typeof setTimeout> | undefined;
    let currentAnimation: Animated.CompositeAnimation | null = null;

    if (isRunning && activeExercise && isActive) {
      const exercise = BREATHING_EXERCISES.find(ex => ex.id === activeExercise);
      if (!exercise) return;

      const animateBreathing = () => {
        if (!isMounted || !isRunning) return;

        // 4-7-8 breathing ball animation on perfect triangle
        if (activeExercise === '478') {
          const currentPhase = exercise.pattern[currentPhaseIndex];
          setPhase(currentPhase.label);
          let targetX = 0;
          let targetY = 0;

          // Set ball position based on phase for perfect triangle movement
          if (currentPhase.label === 'Inhale') {
            // Move from bottom left to top center (inhale up the left side)
            targetX = 0; // Top center of triangle
            targetY = -60; // Top of triangle
          } else if (currentPhase.label === 'Hold') {
            // Move from top to bottom right (hold down the right side)
            targetX = 60; // Bottom right corner
            targetY = 50; // Bottom level
          } else if (currentPhase.label === 'Exhale') {
            // Move from bottom right to bottom left (exhale across the bottom)
            targetX = -60; // Bottom left corner
            targetY = 50; // Bottom level
          }

          // Start ball at bottom left if this is the first animation
          if (currentPhaseIndex === 0 && currentPhase.label === 'Inhale') {
            ballX.setValue(-60);
            ballY.setValue(50);
          }

          // Stop any ongoing animation before starting a new one
          if (currentAnimation) {
            currentAnimation.stop();
          }

          // Animate both X and Y together for smooth triangle movement
          currentAnimation = Animated.parallel([
            Animated.timing(ballX, {
              toValue: targetX,
              duration: currentPhase.duration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            }),
            Animated.timing(ballY, {
              toValue: targetY,
              duration: currentPhase.duration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            })
          ]);

          currentAnimation.start(({ finished }) => {
            if (!isMounted || !isRunning) return;
            if (finished) {
              currentPhaseIndex = (currentPhaseIndex + 1) % exercise.pattern.length;
              // Clear any existing timeout
              if (animationTimeout) {
                clearTimeout(animationTimeout);
              }
              animateBreathing();
            }
          });

          return;
        }

        // Star breathing - ball moves around 5-pointed star
        if (activeExercise === 'equal') {
          // Star ke saare kone: 5 bahar wale peak aur unke beech ke
          // 5 andar wale kone, upar se clockwise. Ball kinaare par
          // chalti hai aur har kone par mudti hai, hawa me nahi.
          // Neeche bane star ki aakriti bhi inhi points se hai.
          const starPoints = [
            { x: 0, y: -80 },       // Top peak
            { x: 19, y: -27 },      // Andar wala kona
            { x: 76, y: -25 },      // Right upper peak
            { x: 31, y: 10 },       // Andar wala kona
            { x: 47, y: 65 },       // Right lower peak
            { x: 0, y: 33 },        // Andar wala kona
            { x: -47, y: 65 },      // Left lower peak
            { x: -31, y: 10 },      // Andar wala kona
            { x: -76, y: -25 },     // Left upper peak
            { x: -19, y: -27 },     // Andar wala kona
          ];

          const nextPointIndex = (currentPhaseIndex + 1) % starPoints.length;
          const targetPoint = starPoints[nextPointIndex];

          // Phase har peak par badalta hai (do kadam = ek peak se
          // agla peak), pehle jaisa hi pattern.
          setPhase(starBreathingPhase(Math.floor(starStepCount / 2)));

          // Start ball at first position if this is the first animation
          if (starStepCount === 0) {
            ballX.setValue(starPoints[0].x);
            ballY.setValue(starPoints[0].y);
          }

          // Stop any ongoing animation before starting a new one
          if (currentAnimation) {
            currentAnimation.stop();
          }

          // Peak se peak 6 second hi hai: aadha raasta andar wale
          // kone tak, aadha wahan se agle peak tak.
          const movementDuration = 3000;

          // Animate ball to next peak point
          currentAnimation = Animated.parallel([
            Animated.timing(ballX, {
              toValue: targetPoint.x,
              duration: movementDuration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            }),
            Animated.timing(ballY, {
              toValue: targetPoint.y,
              duration: movementDuration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            })
          ]);

          currentAnimation.start(({ finished }) => {
            if (!isMounted || !isRunning) return;
            if (finished) {
              currentPhaseIndex = nextPointIndex;
              starStepCount += 1;
              // Clear any existing timeout
              if (animationTimeout) {
                clearTimeout(animationTimeout);
              }
              animateBreathing();
            }
          });

          return;
        } else {
          // Box breathing: BoxBreathingGuide owns the phase and scale.
          // A second parent timer here only desynced from the guide.
          return;
        }
      };

      animateBreathing();
    }

    return () => {
      isMounted = false;
      // Stop any running animations on cleanup
      if (currentAnimation) {
        currentAnimation.stop();
      }
      // Clear any existing timeout
      if (animationTimeout) {
        clearTimeout(animationTimeout);
      }
    };
  }, [isRunning, activeExercise, isActive, size, ballX, ballY]);

  const startExercise = (exerciseId: string, restart = false) => {
    if (isRunning && !restart) return;
    if (restart) setElapsed(0);
    if (activeExercise !== exerciseId) setElapsed(0);
    // No delayed writes that could reactivate this screen after navigating away.
    size.setValue(100);
    ballX.setValue(-60);
    ballY.setValue(40);
    setActiveExercise(exerciseId);
    setIsRunning(true);
    const chosen = BREATHING_EXERCISES.find((ex) => ex.id === exerciseId);
    void recordAudit('breathing.select', 'toolkit', exerciseId, {
      exercise: chosen ? chosen.title.trim() : exerciseId,
    });
  };

  const stopExercise = () => {
    setElapsed(0);
    setIsRunning(false);
    setActiveExercise(null);
    setPhase('Ready');
    size.setValue(100);
    ballX.setValue(-60);
    ballY.setValue(40);
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.gradientBackground} />

      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
  <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Breathing Exercise</Text>
        <View style={{ width: 76 }} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        <View style={styles.heroWrap}>
          <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.heroCircle}>
            <WindIcon />
            {!!activeExercise && <Text style={[styles.heroPhase, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{phase}</Text>}
          </LinearGradient>
          <View style={styles.timerRow}>
            <View style={styles.timerCol}>
              <Text style={[styles.timerNum, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{String(Math.floor(elapsed / 60)).padStart(2, '0')}</Text>
              <Text style={[styles.timerLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>MIN</Text>
            </View>
            <Text style={[styles.timerColon, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>:</Text>
            <View style={styles.timerCol}>
              <Text style={[styles.timerNum, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{String(elapsed % 60).padStart(2, '0')}</Text>
              <Text style={[styles.timerLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SEC</Text>
            </View>
          </View>
          <View style={styles.chipRow}>
            {BREATHING_EXERCISES.map((ex) => (
              <TouchableOpacity key={ex.id} disabled={isRunning}
                onPress={() => startExercise(ex.id)}
                style={[styles.exChip, activeExercise === ex.id && styles.exChipActive]}
                accessibilityRole="button" accessibilityLabel={`Start ${ex.title.trim()}`}
                accessibilityState={{ selected: activeExercise === ex.id, disabled: isRunning }}>
                <Text style={[styles.exChipText, activeExercise === ex.id && styles.exChipTextActive]}>
                  {ex.id === 'box' ? 'Box Breathing' : ex.id === '478' ? '4-7-8 Relax' : 'Star Breathing'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.controlsRow}>
            <TouchableOpacity onPress={() => { if (activeExercise) { setElapsed(0); setIsRunning(false); setTimeout(() => startExercise(activeExercise, true), 50); } }} disabled={!activeExercise} style={styles.controlBtn}
              accessibilityRole="button" accessibilityLabel="Restart exercise" accessibilityState={{ disabled: !activeExercise }}>
              <Ionicons name="play-skip-back-outline" size={24} color="#171233" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { if (isRunning) setIsRunning(false); else if (activeExercise) setIsRunning(true); else startExercise('box'); }}
              style={styles.controlBtn}
              accessibilityRole="button" accessibilityLabel={isRunning ? 'Pause exercise' : activeExercise ? 'Restart exercise from the beginning' : 'Start exercise'}>
              {/* Paused play does not resume mid-phase: the phase
                  restarts from Inhale, so it is labelled Restart. */}
              <Ionicons name={isRunning ? 'pause-outline' : activeExercise ? 'refresh-outline' : 'play-outline'} size={28} color="#171233" />
            </TouchableOpacity>
            <TouchableOpacity onPress={stopExercise} disabled={!activeExercise} style={styles.controlBtn}
              accessibilityRole="button" accessibilityLabel="Stop exercise" accessibilityState={{ disabled: !activeExercise }}>
              <Ionicons name="stop-outline" size={24} color="#171233" />
            </TouchableOpacity>
          </View>
          {!!activeExercise && !isRunning && (
            <Text style={{ color: '#4B4560', fontSize: 13, fontWeight: '600', marginTop: 8, textAlign: 'center' }}>
              Paused — Restart begins again from Inhale.
            </Text>
          )}
        </View>

        <Text style={styles.description}>
          Deep breathing exercises help reduce stress, anxiety, and promote relaxation. Choose an exercise below to begin.
        </Text>

        {/* Breathing Animation */}
        {activeExercise && (
          <View style={styles.animationContainer}>
            {/* Enhanced Box Breathing Components when Box Breathing is active */}
            {activeExercise === 'box' && (
              <View style={styles.enhancedBoxBreathingContainer}>
                <Text style={[styles.activeExerciseTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Box Breathing</Text>

                {/* Box Breathing Guide */}
                <View style={styles.breathingComponentCard}>
                  <Text style={[styles.componentTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Box Breathing Guide</Text>
                  <BoxBreathingGuide isActive={isActive && isRunning} />
                </View>

                {/* Breath Pacer with Audio */}
                <View style={styles.breathingComponentCard}>
                  <Text style={[styles.componentTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Audio-Enhanced Breathing</Text>
                  <BreathPacerWithAudio />
                </View>
              </View>
            )}

            {/* Perfect Triangle visualization for 4-7-8 Breathing */}
            {activeExercise === '478' && (
              <View style={styles.triangleContainer}>
                <View style={styles.perfectTriangle}>
                  {/* Perfect triangle using border styles */}
                  <View style={styles.triangleShape} />

                  {/* Animated ball moving around the triangle */}
                  <Animated.View style={[
                    styles.animatedBall,
                    {
                      transform: [
                        { translateX: ballX },
                        { translateY: ballY }
                      ]
                    }
                  ]} />

                  {/* Phase labels at triangle vertices */}
                  <Text style={[styles.phaseLabel, styles.topLabel]}>Inhale (4s)</Text>
                  <Text style={[styles.phaseLabel, styles.rightLabel]}>Hold (7s)</Text>
                  <Text style={[styles.phaseLabel, styles.leftLabel]}>Exhale (8s)</Text>
                </View>

                {/* Current phase display */}
                <View style={styles.phaseDisplayContainer}>
                  <Text style={[styles.currentPhaseText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{phase}</Text>
                  <Text style={styles.triangleInstructions}>Follow the breathing pattern around the triangle</Text>
                </View>
              </View>
            )}

            {/* Star shape with moving ball for Star Breathing */}
            {activeExercise === 'equal' && (
              <View style={styles.starContainer}>
                {/* Static star background */}
                <View style={styles.starWrapper}>
                  {/* Star ball wale points se hi bana hai, isliye ball
                      bilkul uske kinaare par chalti hai. */}
                  <Svg width={220} height={220} viewBox="0 0 220 220" style={{ position: 'absolute' }}>
                    <Polygon
                      points="110,30 129,83 186,85 141,120 157,175 110,143 63,175 79,120 34,85 91,83"
                      fill="#E7E4FB"
                      stroke="#C99536"
                      strokeWidth={3}
                      strokeLinejoin="round"
                    />
                  </Svg>

                  {/* Animated ball moving around star peaks */}
                  <Animated.View style={[
                    styles.starBall,
                    {
                      transform: [
                        { translateX: ballX },
                        { translateY: ballY }
                      ]
                    }
                  ]} />
                </View>

                {/* Phase display */}
                <View style={styles.starPhaseContainer}>
                  <Text style={styles.starPhaseText}>{phase}</Text>
                  <Text style={[styles.starSubText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Follow the ball around the star</Text>
                </View>
              </View>
            )}

            <TouchableOpacity onPress={stopExercise} style={styles.stopButton} accessibilityRole="button" accessibilityLabel="Stop exercise">
              <Text style={[styles.stopButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Stop</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Exercise Cards */}
        {BREATHING_EXERCISES.map((exercise) => (
          <View key={exercise.id} style={styles.exerciseCard}>
            <Text style={styles.exerciseTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{exercise.title}</Text>
            <Text style={styles.exerciseDescription}>{exercise.description}</Text>

            <TouchableOpacity
              onPress={() => startExercise(exercise.id)}
              style={[
                styles.startButton,
                activeExercise === exercise.id && styles.activeButton
              ]}
              disabled={isRunning}
              accessibilityRole="button"
              accessibilityLabel={activeExercise === exercise.id ? `${exercise.title.trim()} active` : `Start ${exercise.title.trim()}`}
              accessibilityState={{ disabled: isRunning }}
            >
              <Text style={[
                styles.startButtonText,
                activeExercise === exercise.id && styles.activeButtonText
              ]}>
                {activeExercise === exercise.id ? 'Active' : 'Start'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}

        {/* Tips */}
        <View style={styles.tipsCard}>
          <Text style={[styles.tipsTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Breathing Tips</Text>
          <Text style={styles.tipText}>• Find a comfortable, quiet place</Text>
          <Text style={styles.tipText}>• Breathe through your nose when possible</Text>
          <Text style={styles.tipText}>• Focus on your breath, not distractions</Text>
          <Text style={styles.tipText}>• Practice regularly for best results</Text>
          <Text style={styles.tipText}>• Stop if you feel dizzy or uncomfortable</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradientBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
      },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: HEADER_TOP_PADDING,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 24,
    marginRight: 15,
  },
  backButtonText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: '#171233',
    fontSize: 17,
    fontWeight: 'bold',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  description: {
    color: '#4B4560',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 25,
    fontStyle: 'italic',
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    padding: 15,
    borderRadius: 16,
  },
  animationContainer: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    borderRadius: 24,
    paddingVertical: 30,
  },
  breathingCircle: {
    backgroundColor: 'rgba(247, 240, 254, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  phaseText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#5B4BC4',
  },
  stopButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#C2436B',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 24,
  },
  stopButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  exerciseCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 20,
    padding: 20,
    marginBottom: 15,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  exerciseTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 8,
  },
  exerciseDescription: {
    fontSize: 16,
    color: '#5B4BC4',
    marginBottom: 15,
    lineHeight: 22,
  },
  startButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 12,
    paddingHorizontal: 25,
    borderRadius: 25,
    alignItems: 'center',
  },
  activeButton: {
    backgroundColor: '#171233',
  },
  startButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  activeButtonText: {
    color: 'white',
  },
  tipsCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 20,
    padding: 20,
    marginTop: 10,
  },
  tipsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 15,
    textAlign: 'center',
  },
  tipText: {
    fontSize: 14,
    color: '#5B4BC4',
    marginBottom: 8,
    lineHeight: 20,
  },
  lineContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  animatedBall: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 16,
    backgroundColor: '#E7E4FB',
    borderWidth: 2,
    borderColor: '#8B7AC8',
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.6,
    shadowRadius: 6,
    zIndex: 10,
  },
  breathingLine: {
    width: 200,
    height: 160,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  verticalLine: {
    position: 'absolute',
    width: 4,
    height: 120,
    backgroundColor: 'rgba(247, 240, 254, 0.8)',
    borderRadius: 2,
  },
  phaseLabel: {
    position: 'absolute',
    fontSize: 12,
    fontWeight: 'bold',
    color: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: 'rgba(23,18,51,0.25)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    textAlign: 'center',
  },
  topPhaseLabel: {
    top: -10,
    left: 20,
  },
  middlePhaseLabel: {
    top: 50,
    left: 20,
  },
  bottomPhaseLabel: {
    bottom: -10,
    left: 20,
  },
  phaseDisplayContainer: {
    marginTop: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  currentPhaseText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
  },
  enhancedBreathingSection: {
    marginVertical: 20,
    padding: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    borderRadius: 24,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 20,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  breathingComponentCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  componentTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 10,
  },
  enhancedBoxBreathingContainer: {
    width: '100%',
    paddingHorizontal: 10,
  },
  activeExerciseTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 20,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  // Perfect Triangle styles for 4-7-8 breathing
  triangleContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  perfectTriangle: {
    width: 220,
    height: 200,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  triangleShape: {
    position: 'absolute',
    width: 0,
    height: 0,
    borderLeftWidth: 80,
    borderRightWidth: 80,
    borderBottomWidth: 140,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: 'rgba(255, 255, 255, 0.9)',
    borderStyle: 'solid',
    top: 10,
    // Shadow/elevation nahi: border wale triangle par woh peeche
    // ek square dabba bana deta tha.
  },
  topLabel: {
    position: 'absolute',
    top: -10,
    left: '50%',
    transform: [{ translateX: -50 }],
    fontSize: 14,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  rightLabel: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#4B4560',
    textAlign: 'center',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  leftLabel: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#4B4560',
    textAlign: 'center',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  triangleInstructions: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
    marginTop: 5,
    fontStyle: 'italic',
  },
  starContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    borderRadius: 24,
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  starWrapper: {
    width: 220,
    height: 220,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  staticStar: {
    fontSize: 160,
    textAlign: 'center',
    color: '#E7E4FB',
    textShadowColor: 'rgba(255, 215, 0, 0.5)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 15,
  },
  starBall: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 16,
    backgroundColor: '#B3A6E6',
    borderWidth: 2,
    borderColor: '#FFF',
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.8,
    shadowRadius: 6,
    zIndex: 10,
  },
  breathingStar: {
    textAlign: 'center',
    textShadowColor: 'rgba(255, 215, 0, 0.8)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 20,
  },
  starPhaseContainer: {
    marginTop: 20,
    alignItems: 'center',
  },
  starPhaseText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#171233',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
  },
  starSubText: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 5,
    fontStyle: 'italic',
  },

  heroWrap: { alignItems: 'center', marginBottom: 24 },
  heroCircle: { width: 280, height: 280, borderRadius: 140, alignItems: 'center', justifyContent: 'center', shadowColor: '#8B7AC8', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  heroPhase: { fontSize: 20, fontWeight: '800', color: '#171233', marginTop: 12 },
  timerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, marginTop: 34 },
  timerCol: { alignItems: 'center', minWidth: 64 },
  timerNum: { fontSize: 34, fontWeight: '800', color: '#171233' },
  timerLab: { fontSize: 11, letterSpacing: 1.2, color: '#4B4560', fontWeight: '700', marginTop: 2 },
  timerColon: { fontSize: 30, fontWeight: '800', color: '#171233' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 24 },
  exChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 26, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB' },
  exChipActive: { backgroundColor: '#171233', borderColor: '#171233' },
  exChipText: { fontSize: 13, fontWeight: '700', color: '#4B4560' },
  exChipTextActive: { color: '#FFFFFF' },
  controlsRow: { flexDirection: 'row', alignItems: 'center', gap: 34, marginTop: 26 },
  controlBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
