// Lavender Sunset Dream theme: a calm purple family from pale mist to
// deep violet, with the faintest warm sun-yellow used only as a tiny
// glow so the app still reads as purple. Bright surfaces only; text
// stays black/dark so it is readable everywhere (Varun, 20 Dec 2026).
export const Colors = {
  primary: '#7452C2',
  primaryDeep: '#5C389E',
  primaryLight: '#8A72D6',
  secondary: '#A589E8',
  secondaryLight: '#C3A6E8',
  tertiary: '#C3A6E8',
  accent: '#A589E8',
  accentLight: '#E2D5F0',
  sunGlow: '#F6D67C',
  sunGlowSoft: '#FBEFC4',
  brandViolet: '#7452C2',
  brandPink: '#8A72D6',
  brandPinkLight: '#C3A6E8',
  gradient: ['#C3A6E8', '#A589E8', '#7452C2'] as const,
  gradientSoft: ['#F7F2FC', '#EFE6FA', '#E2D5F0'] as const,
  gradientSky: ['#F0E7FA', '#E9DFF8', '#EEE3E9', '#F6EAD2'] as const,
  // App background sampled from Varun's Home screenshot (20 Dec 2026):
  // lavender at the top, soft pink in the middle, cream at the bottom.
  // Every screen uses this one gradient so the whole app matches.
  backgroundGradient: ['#F0E7FA', '#E9DFF8', '#EEE3E9', '#F6EAD2'] as const,
  backgroundGradientLocations: [0, 0.45, 0.68, 1] as const,
  background: '#F0E7FA',
  backgroundLight: '#F7F0FE',
  // Card/button surfaces sampled from the student panel (Evening Calm
  // Home): soft lavender, pink and light blue instead of stark white,
  // so no page reads as plain white-white against the gradient.
  surface: '#F7F0FE',
  cardLavender: '#EFE9FB',
  cardPink: '#FBDCE6',
  cardBlue: '#E3EAFB',
  cardCream: '#F6EAD2',
  text: '#171233',
  textSecondary: '#4B4560',
  textLight: '#4B4560',
  buttonPrimary: '#7452C2',
  buttonSecondary: '#8A72D6',
  buttonDisabled: '#E2D5F0',
  primaryOverlay: 'rgba(92, 56, 158, 0.85)',
  backgroundOverlay: 'rgba(247, 242, 252, 0.92)',
  success: '#5E9C76',
  error: '#C94F6D',
  warning: '#D9A441',
  white: '#FFFFFF',
  black: '#171233',
  transparent: 'transparent',
  border: '#E2D5F0',
  shadow: '#C3A6E8',
};
export const Spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const Radius = { sm: 12, md: 16, lg: 20, pill: 25 };
