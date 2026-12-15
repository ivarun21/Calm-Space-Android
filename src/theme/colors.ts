export const Colors = {
  // Primary Purple Theme - Sequential from dark to light
  primary: '#4A148C',      // Deep purple (darkest)
  primaryLight: '#6A1B9A', // Medium dark purple
  secondary: '#8E24AA',    // Standard purple
  secondaryLight: '#AB47BC', // Light purple
  tertiary: '#BA68C8',     // Lighter purple
  accent: '#CE93D8',       // Very light purple
  accentLight: '#E1BEE7',  // Soft purple
  // Logo colours: vivid violet brain + pink roses.
  brandViolet: '#5E17EB',
  brandPink: '#D81B9A',
  brandPinkLight: '#F48FB1',
  gradient: ['#4A148C', '#7B1FA2', '#D81B9A'] as const,
  gradientSoft: ['#F3E5F5', '#FCE4F3'] as const,

  // Background Colors - Sequential purple tones
  background: '#F6EFFA',   // Very light purple background
  backgroundLight: '#F8F5F9', // Almost white with purple tint
  surface: '#FFFFFF',      // Pure white for cards/surfaces

  // Text Colors - Sequential purple shades
  text: '#2E1B3D',         // Dark purple text
  textSecondary: '#5E4B6B', // Medium purple text
  textLight: '#8B7B93',    // Light purple text

  // Interactive Colors
  buttonPrimary: '#6A1B9A', // Primary button color
  buttonSecondary: '#AB47BC', // Secondary button color
  buttonDisabled: '#D1C4E9', // Disabled button color

  // Overlay Colors
  primaryOverlay: 'rgba(74, 20, 140, 0.85)', // Primary with transparency
  backgroundOverlay: 'rgba(243, 229, 245, 0.9)', // Background with transparency

  // Status Colors
  success: '#2E7D32',
  error: '#C2185B',        // Dark pink error
  warning: '#F9A825',

  // Utility Colors
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',

  // Border and Shadow Colors
  border: '#E1BEE7',       // Light purple-pink border
  shadow: '#B39DDB',       // Purple shadow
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
