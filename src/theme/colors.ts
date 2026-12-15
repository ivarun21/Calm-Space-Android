// Pastel Sunset Dream theme: soft pink, peach, coral, lavender and a
// hint of sky blue, always blended as gradients instead of solid
// saturated colour. Text stays a deep warm plum so it remains readable
// on the pale pastel surfaces.
export const Colors = {
  // Primary pastel rose family, deepest first.
  primary: '#B8567A',      // Dusty rose (buttons, headings, icons)
  primaryLight: '#CE7A97', // Softer rose
  secondary: '#E08A6D',    // Pastel coral-peach
  secondaryLight: '#F0A98F', // Light peach
  tertiary: '#A78BCA',     // Pastel lavender
  accent: '#F2A7C3',       // Pastel pink
  accentLight: '#FBDCE9',  // Pale pink
  // Sunset mixture used wherever a gradient can replace a solid fill.
  brandViolet: '#8E6BBF',  // Dusty lavender
  brandPink: '#E87FA5',    // Pastel rose pink
  brandPinkLight: '#F7BCD3',
  gradient: ['#F2A7C3', '#F6B98D', '#B9A7E0'] as const,
  gradientSoft: ['#FFF1E6', '#FFE4EC', '#E9E2FF'] as const,
  gradientSky: ['#FFE4EC', '#FDEBD7', '#DFF0FA'] as const,

  // Warm pastel backgrounds.
  background: '#FFF6EE',   // Peach cream
  backgroundLight: '#FFF9F4',
  surface: '#FFFDFB',      // Warm white for cards/surfaces

  // Warm plum text, dark enough for contrast on pastel.
  text: '#4A2C3A',
  textSecondary: '#7A5A68',
  textLight: '#A98A96',

  // Interactive colours.
  buttonPrimary: '#C05C7E',
  buttonSecondary: '#E8977A',
  buttonDisabled: '#F3D9DE',

  // Overlay colours.
  primaryOverlay: 'rgba(184, 86, 122, 0.85)',
  backgroundOverlay: 'rgba(255, 241, 230, 0.92)',

  // Softened status colours, still recognisable.
  success: '#5E9C76',
  error: '#C94F6D',
  warning: '#D9A441',

  // Utility colours.
  white: '#FFFFFF',
  black: '#4A2C3A',
  transparent: 'transparent',

  // Border and shadow colours.
  border: '#F3D3DC',
  shadow: '#E8B4C4',
};

// Shared spacing scale (4pt grid) for screens adopting theme tokens.
export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

// Shared corner radii: inputs/buttons sm, cards md/lg, pill buttons/tab bars.
export const Radius = {
  sm: 12,
  md: 16,
  lg: 20,
  pill: 25,
};
