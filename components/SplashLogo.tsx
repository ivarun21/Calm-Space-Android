import { Image } from 'react-native';

// Calm Space logo (pastel brain + flowers). Rendered from the same
// traced vector paths as assets/images/splash-logo.png: mounting 140
// SVG Path components on splash/login/signup was heavy on old phones,
// a single transparent PNG looks identical and mounts instantly.
// Vector source kept at assets/images/splash-logo.svg (not bundled).
const LOGO = require('../assets/images/splash-logo.png');

export default function SplashLogo({ size = 180 }: { size?: number }) {
  return (
    <Image fadeDuration={0}
      source={LOGO}
      style={{ width: size, height: (size * 885) / 915 }}
      resizeMode="contain"
      accessibilityLabel="Calm Space"
    />
  );
}
