import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

// Own mood faces, drawn as vector icons. Genuine yellow face like
// the emoji had, same expression, but our own drawing. No emoji.
export type MoodKind =
  | 'happy' | 'good' | 'neutral' | 'sad'
  | 'angry' | 'anxious' | 'stressed' | 'tired';

const LABEL_KIND: Record<string, MoodKind> = {
  Happy: 'happy', Joyful: 'happy',
  Good: 'good', Calm: 'good',
  Neutral: 'neutral',
  Sad: 'sad', Restless: 'sad',
  Angry: 'angry',
  Anxious: 'anxious',
  Stressed: 'stressed',
  Tired: 'tired',
};

export function moodKindForLabel(label: string): MoodKind {
  return LABEL_KIND[label] ?? 'neutral';
}

// Purani entries mood ko emoji key se rakhti hain; screen par hamesha
// apna yellow MoodIcon dikhta hai, emoji kabhi nahi.
const EMOJI_KIND: Record<string, MoodKind> = {
  '😄': 'happy', '🙂': 'good', '😐': 'neutral', '😔': 'sad',
  '😡': 'angry', '😰': 'anxious', '😖': 'stressed', '🥱': 'tired',
};
const EMOJI_LABEL: Record<string, string> = {
  '😄': 'Happy', '🙂': 'Good', '😐': 'Neutral', '😔': 'Sad',
  '😡': 'Angry', '😰': 'Anxious', '😖': 'Stressed', '🥱': 'Tired',
};

export function moodKindForEmoji(emoji: string): MoodKind {
  return EMOJI_KIND[emoji] ?? 'neutral';
}

export function moodLabelForEmoji(emoji: string): string {
  return EMOJI_LABEL[emoji] ?? '';
}

const INK = '#7A4A12';
const FILL = '#FFD94D';
const CREAM = '#FFB84D';

export function MoodIcon({ kind, size = 40 }: { kind: MoodKind; size?: number }) {
  const eye = (cx: number, cy = 13) => <Circle cx={cx} cy={cy} r={1.5} fill={INK} />;
  const arcEye = (d: string) => (
    <Path d={d} fill="none" stroke={INK} strokeWidth={1.9} strokeLinecap="round" />
  );
  const mouth = (d: string) => (
    <Path d={d} fill="none" stroke={INK} strokeWidth={1.9} strokeLinecap="round" />
  );

  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
      <Circle cx={16} cy={16} r={12.5} fill={kind === 'angry' ? '#F6A05C' : kind === 'anxious' ? '#F7C65C' : FILL} stroke={INK} strokeWidth={1.6} />
      
      {(kind === 'happy' || kind === 'good') && (<><Circle cx={8.5} cy={19} r={2.2} fill={CREAM} opacity={0.75} /><Circle cx={23.5} cy={19} r={2.2} fill={CREAM} opacity={0.75} /></>)}
      {kind === 'happy' && (
        <>
          {arcEye('M8.5 13.5c1-1.6 3-1.6 4 0')}
          {arcEye('M19.5 13.5c1-1.6 3-1.6 4 0')}
          <Path d="M10 18.5c1.6 3.4 10.4 3.4 12 0c-1.8 1-10.2 1-12 0z" fill={INK} />
        </>
      )}
      {kind === 'good' && (
        <>
          {eye(11.5)}
          {eye(20.5)}
          {mouth('M11 19c1.6 2.2 8.4 2.2 10 0')}
        </>
      )}
      {kind === 'neutral' && (
        <>
          {eye(11.5)}
          {eye(20.5)}
          {mouth('M11.5 20.5h9')}
        </>
      )}
      {kind === 'sad' && (
        <>
          {arcEye('M8.5 12.5c1.2-1 2.8-1 4 0')}
          {arcEye('M19.5 12.5c1.2-1 2.8-1 4 0')}
          {eye(11.5, 15)}
          {eye(20.5, 15)}
          {mouth('M11 22.5c1.6-2 8.4-2 10 0')}
        </>
      )}
      {kind === 'angry' && (
        <>
          <Path d="M8 10.5l4.5 2.2M24 10.5l-4.5 2.2" stroke={INK} strokeWidth={2} strokeLinecap="round" />
          {eye(11.5, 15.5)}
          {eye(20.5, 15.5)}
          {mouth('M11 23c1.6-2 8.4-2 10 0')}
        </>
      )}
      {kind === 'anxious' && (
        <>
          {arcEye('M8.5 11.5c1.2-1.2 2.8-1.2 4 0')}
          {arcEye('M19.5 11.5c1.2-1.2 2.8-1.2 4 0')}
          {eye(11.5, 15)}
          {eye(20.5, 15)}
          {mouth('M12 21.5c1-1 2 1 3 0s2 1 3 0 1.5.8 2 .3')}
          <Path d="M25.5 15c1 1.6 1 2.8 0 3.6c-1-.8-1-2 0-3.6z" fill={INK} />
        </>
      )}
      {kind === 'stressed' && (
        <>
          <Path d="M8.5 11l4 3M12.5 11l-4 3M19.5 11l4 3M23.5 11l-4 3" stroke={INK} strokeWidth={1.9} strokeLinecap="round" />
          {mouth('M10.5 21.5c1-1.2 2 1 3 0s2 1 3 0 2 1 3 0 1.5.8 2 .3')}
        </>
      )}
      {kind === 'tired' && (
        <>
          {arcEye('M8.5 13.5c1.2 1 2.8 1 4 0')}
          {arcEye('M19.5 13.5c1.2 1 2.8 1 4 0')}
          <Circle cx={16} cy={20.5} r={2.2} fill="none" stroke={INK} strokeWidth={1.9} />
          <Path d="M23 6.5h3l-3 3h3" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </Svg>
  );
}
