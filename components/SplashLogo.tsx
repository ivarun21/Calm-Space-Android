import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';

// Calm Space logo traced as vector paths from the approved design:
// soft lavender brain maze on the left, pale pink vines with small
// purple flowers on the right. Colours sampled from the design itself:
// brain #B98CF5, vines #F0A8E8, deep accents only on the small flowers.
export default function SplashLogo({ size = 180 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessibilityLabel="Calm Space">
      <Defs>
        <LinearGradient id="brain" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#C39BFF" />
          <Stop offset="1" stopColor="#AC7BF2" />
        </LinearGradient>
      </Defs>

      {/* Left half: brain */}
      <Path
        d="M96 30 C92 18 78 12 66 18 C54 24 50 38 56 48 C44 46 34 56 36 68 C26 76 22 90 28 100 C18 112 22 130 34 136 C30 152 42 166 56 166 C60 180 76 188 88 182 L96 178 Z"
        fill="url(#brain)"
      />
      {/* Brain maze grooves, white like the design */}
      <G fill="none" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round">
        <Path d="M84 32 C74 40 74 54 86 60 C90 62 94 62 96 60" />
        <Path d="M52 58 C62 66 64 80 54 90 C48 96 40 98 34 94" />
        <Path d="M36 112 C50 106 64 112 66 124" />
        <Path d="M58 142 C70 134 86 138 90 150" />
        <Path d="M66 96 C74 90 84 92 90 100" />
      </G>

      {/* Right half: pale pink vine outline, delicate */}
      <G fill="none" stroke="#F0A8E8" strokeWidth="3" strokeLinecap="round">
        <Path d="M104 38 L104 170 C104 182 114 188 126 186 C152 182 170 162 172 134 C174 106 162 78 144 60" />
        <Path d="M104 80 C116 76 124 68 128 58" />
        <Path d="M104 106 C120 98 138 102 148 114 C156 124 154 136 146 142" />
        <Path d="M104 144 C114 142 122 134 124 124" />
        <Path d="M112 186 C118 172 132 166 144 170" />
      </G>
      {/* Small pale pink leaves on vines */}
      <G fill="#F5B8EC">
        <Ellipse cx="156" cy="54" rx="3.5" ry="7" transform="rotate(30 156 54)" />
        <Ellipse cx="170" cy="80" rx="3.5" ry="7" transform="rotate(24 170 80)" />
        <Ellipse cx="114" cy="94" rx="3.5" ry="7" transform="rotate(-30 114 94)" />
        <Ellipse cx="112" cy="170" rx="3" ry="6" transform="rotate(-24 112 170)" />
      </G>

      {/* Top tulip: deep blue-purple petals, lavender centre */}
      <G>
        <Path d="M126 58 C115 52 109 39 112 27 C120 33 126 43 126 58 Z" fill="#5B3DF0" />
        <Path d="M126 58 C137 52 143 39 140 27 C132 33 126 43 126 58 Z" fill="#3D00B8" />
        <Path d="M126 58 C119 47 119 32 126 22 C133 32 133 47 126 58 Z" fill="#B98CF5" />
      </G>

      {/* Trumpet flowers, pale lavender-pink */}
      <G fill="#D9A6F5">
        <Path d="M148 68 L172 60 L162 78 C156 83 149 80 148 68 Z" />
        <Path d="M112 126 L134 117 L129 136 C122 141 113 136 112 126 Z" />
        <Path d="M112 182 L136 175 L128 192 C121 196 113 192 112 182 Z" />
      </G>

      {/* Magenta leaf, centre right */}
      <Path d="M134 100 C147 89 165 87 176 94 C169 107 152 112 141 107 C136 104 133 102 134 100 Z" fill="#8E00B0" />

      {/* Small tulips */}
      <G>
        <Path d="M165 130 C158 126 155 117 157 110 C162 115 165 122 165 130 Z" fill="#5B3DF0" />
        <Path d="M165 130 C172 126 175 117 173 110 C168 115 165 122 165 130 Z" fill="#3D00B8" />
        <Path d="M118 162 C111 158 108 149 110 142 C115 147 118 154 118 162 Z" fill="#5B3DF0" />
        <Path d="M118 162 C125 158 128 149 126 142 C121 147 118 154 118 162 Z" fill="#3D00B8" />
      </G>

      {/* Roses: pale with purple swirl, like the design */}
      <G>
        <Circle cx="130" cy="82" r="11" fill="#EDE6FF" />
        <Path d="M122 82 a8 8 0 1 1 8 8 a5 5 0 1 0 -5 -5 a2.5 2.5 0 1 1 2.5 2.5" fill="none" stroke="#6D28D9" strokeWidth="2.2" strokeLinecap="round" />
        <Circle cx="152" cy="150" r="14" fill="#EDE6FF" />
        <Path d="M142 150 a10 10 0 1 1 10 10 a6 6 0 1 0 -6 -6 a3 3 0 1 1 3 3" fill="none" stroke="#6D28D9" strokeWidth="2.4" strokeLinecap="round" />
      </G>
    </Svg>
  );
}
