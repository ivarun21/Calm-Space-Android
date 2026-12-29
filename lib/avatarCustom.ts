// Apple-style avatar choices (reference: apple-avatar-customize.html)
// saved in the existing profile_picture_index column, so every panel
// and device syncs through the profile row with no new database field.
// 0-19 preset photos (unchanged), 1000+ emoji, 2000+ monogram.
export type AvatarGradient = readonly [string, string];
export const AVATAR_COLORS: { name: string; colors: AvatarGradient }[] = [
  { name: 'Coral', colors: ['#ff8f7d', '#e83a3a'] },
  { name: 'Yellow', colors: ['#ffe98a', '#f5b921'] },
  { name: 'Mint', colors: ['#8fe6ba', '#4c9a6c'] },
  { name: 'Slate', colors: ['#93b2b8', '#3d5a66'] },
  { name: 'Mauve', colors: ['#b57f76', '#6e2f2c'] },
  { name: 'Taupe', colors: ['#dcc6b2', '#9a7c62'] },
  { name: 'Gray', colors: ['#adadb3', '#55555c'] },
  { name: 'Blue', colors: ['#4d62dd', '#1c2a8a'] },
  { name: 'Pink', colors: ['#f6cdd8', '#e85aa8'] },
  { name: 'Violet Sky', colors: ['#9a6bff', '#7fe3e0'] },
  { name: 'Lime', colors: ['#eef28a', '#8fd14f'] },
  { name: 'Cyan', colors: ['#72e6da', '#3aa7e8'] },
  { name: 'Peach', colors: ['#ffd69e', '#ff7a7a'] },
  { name: 'Mint Peach', colors: ['#c2ead2', '#ffb37a'] },
];
// Reference default emoji, each with its own background.
export const AVATAR_EMOJIS: { emoji: string; colors: AvatarGradient }[] = [
  { emoji: '😂', colors: ['#84bab2', '#2f6f6a'] },
  { emoji: '❤️', colors: ['#e2cba9', '#a67c52'] },
  { emoji: '😍', colors: ['#f294c6', '#c22a7d'] },
  { emoji: '😒', colors: ['#9faaf2', '#4a55c0'] },
  { emoji: '👌', colors: ['#ff9270', '#e8321e'] },
  { emoji: '☺️', colors: ['#6fbbf2', '#1e6fd9'] },
  { emoji: '😊', colors: ['#84bab2', '#2f6f6a'] },
  { emoji: '😘', colors: ['#ffdd45', '#ff9d00'] },
  { emoji: '😭', colors: ['#a3cf92', '#4a7d3a'] },
  { emoji: '😩', colors: ['#84bab2', '#2f6f6a'] },
  { emoji: '💕', colors: ['#84bab2', '#2f6f6a'] },
];
export const AVATAR_FONTS = [
  { name: 'Rounded', fontFamily: undefined, fontWeight: '700' },
  { name: 'Pro', fontFamily: undefined, fontWeight: '600' },
  { name: 'Serif', fontFamily: 'serif', fontWeight: '600' },
  { name: 'Condensed', fontFamily: 'sans-serif-condensed', fontWeight: '700' },
] as const;
// 16 reference suggestions: background + font + weight.
export const AVATAR_SUGGESTIONS: { colors: AvatarGradient; font: number; weight: string }[] = [
  { colors: ['#cfd892', '#7d8f3a'], font: 1, weight: '300' },
  { colors: ['#bd8f62', '#5e3418'], font: 3, weight: '600' },
  { colors: ['#aedba0', '#3f7d3a'], font: 0, weight: '700' },
  { colors: ['#6e7fe2', '#26339e'], font: 1, weight: '400' },
  { colors: ['#e3cda6', '#a67c4a'], font: 2, weight: '400' },
  { colors: ['#ff9e7d', '#e83a1e'], font: 0, weight: '700' },
  { colors: ['#adb7f6', '#5560c8'], font: 0, weight: '700' },
  { colors: ['#bcc8ca', '#5a6a6e'], font: 1, weight: '300' },
  { colors: ['#f79ecb', '#c22a7d'], font: 3, weight: '600' },
  { colors: ['#b89ee3', '#5e3a9e'], font: 0, weight: '700' },
  { colors: ['#7fc6f6', '#1e6fd9'], font: 1, weight: '400' },
  { colors: ['#ffe54f', '#ff9d00'], font: 2, weight: '400' },
  { colors: ['#ffbc4f', '#e86a00'], font: 0, weight: '700' },
  { colors: ['#abe3f2', '#3a9ac2'], font: 0, weight: '700' },
  { colors: ['#93ccc4', '#2f6f6a'], font: 1, weight: '300' },
  { colors: ['#d4da94', '#7d8f3a'], font: 3, weight: '600' },
];
// Every selectable background in one list; index fits in two digits.
export const AVATAR_BACKGROUNDS: AvatarGradient[] = [
  ...AVATAR_COLORS.map((c) => c.colors),
  ...AVATAR_EMOJIS.map((e) => e.colors),
  ...AVATAR_SUGGESTIONS.map((s) => s.colors),
];
export const emojiBackgroundIndex = (emojiIndex: number) => AVATAR_COLORS.length + emojiIndex;
export const suggestionBackgroundIndex = (i: number) =>
  AVATAR_COLORS.length + AVATAR_EMOJIS.length + i;

export type CustomAvatar =
  | { kind: 'emoji'; emoji: string; emojiIndex: number; backgroundIndex: number; colors: AvatarGradient }
  | { kind: 'monogram'; font: number; weight: string; backgroundIndex: number; colors: AvatarGradient };

const WEIGHTS = ['300', '400', '600', '700'];
export function encodeEmojiAvatar(emojiIndex: number, backgroundIndex: number): number {
  return 1000 + emojiIndex * 100 + backgroundIndex;
}
export function encodeMonogramAvatar(font: number, weight: string, backgroundIndex: number): number {
  const w = Math.max(0, WEIGHTS.indexOf(weight));
  return 2000 + (font * WEIGHTS.length + w) * 100 + backgroundIndex;
}
export function decodeCustomAvatar(index: unknown): CustomAvatar | null {
  const value = typeof index === 'string' && index.trim() !== '' ? Number(index) : index;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  const backgroundIndex = value % 100;
  if (backgroundIndex >= AVATAR_BACKGROUNDS.length) return null;
  const colors = AVATAR_BACKGROUNDS[backgroundIndex];
  if (value >= 1000 && value < 2000) {
    const emojiIndex = Math.floor((value - 1000) / 100);
    if (emojiIndex >= AVATAR_EMOJIS.length) return null;
    return { kind: 'emoji', emoji: AVATAR_EMOJIS[emojiIndex].emoji, emojiIndex, backgroundIndex, colors };
  }
  if (value >= 2000 && value < 2000 + AVATAR_FONTS.length * WEIGHTS.length * 100) {
    const combo = Math.floor((value - 2000) / 100);
    return {
      kind: 'monogram',
      font: Math.floor(combo / WEIGHTS.length),
      weight: WEIGHTS[combo % WEIGHTS.length],
      backgroundIndex,
      colors,
    };
  }
  return null;
}
export const isCustomAvatarIndex = (index: unknown) => decodeCustomAvatar(index) !== null;
