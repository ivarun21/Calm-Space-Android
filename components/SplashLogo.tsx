import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

// Calm Space logo traced as vector paths from the approved design:
// lavender brain maze on the left, pink vines with purple flowers on the
// right. SVG keeps it sharp at any size instead of a blurry image.
export default function SplashLogo({ size = 180 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessibilityLabel="Calm Space">
      {/* Left half: brain */}
      <Path
        d="M96 30 C92 18 78 12 66 18 C54 24 50 38 56 48 C44 46 34 56 36 68 C26 76 22 90 28 100 C18 112 22 130 34 136 C30 152 42 166 56 166 C60 180 76 188 88 182 L96 178 Z"
        fill="#B07FF0"
      />
      {/* Brain maze grooves */}
      <G fill="none" stroke="#F6E9FD" strokeWidth="7" strokeLinecap="round">
        <Path d="M82 34 C74 42 76 54 86 58" />
        <Path d="M54 62 C62 70 62 82 54 90" />
        <Path d="M40 108 C52 104 62 110 64 120" />
        <Path d="M62 138 C72 132 84 136 88 144" />
      </G>

      {/* Right half: pink vine outline */}
      <G fill="none" stroke="#E8A9E8" strokeWidth="3.5" strokeLinecap="round">
        <Path d="M104 36 L104 172 C104 182 114 188 126 186 C152 182 172 160 174 132 C176 104 164 76 144 58" />
        <Path d="M104 78 C116 74 124 66 128 56" />
        <Path d="M104 104 C120 96 138 100 148 112 C156 122 154 134 146 140" />
        <Path d="M104 142 C114 140 122 132 124 122" />
        <Path d="M112 186 C118 172 132 166 144 170" />
        <Path d="M132 150 C130 138 138 128 148 126" />
      </G>
      {/* Small pink leaves on vines */}
      <G fill="#E8A9E8">
        <Ellipse cx="158" cy="52" rx="4" ry="8" transform="rotate(30 158 52)" />
        <Ellipse cx="172" cy="78" rx="4" ry="8" transform="rotate(24 172 78)" />
        <Ellipse cx="114" cy="92" rx="4" ry="8" transform="rotate(-30 114 92)" />
        <Ellipse cx="112" cy="172" rx="3.5" ry="7" transform="rotate(-24 112 172)" />
      </G>

      {/* Top tulip */}
      <G>
        <Path d="M126 58 C114 52 108 38 112 26 C120 32 126 42 126 58 Z" fill="#6040F0" />
        <Path d="M126 58 C138 52 144 38 140 26 C132 32 126 42 126 58 Z" fill="#5000C0" />
        <Path d="M126 58 C118 46 118 30 126 20 C134 30 134 46 126 58 Z" fill="#B07FF0" />
      </G>

      {/* Trumpet flowers, light purple */}
      <G fill="#C99FF0">
        <Path d="M146 66 L174 58 L162 78 C156 84 148 80 146 66 Z" />
        <Path d="M110 124 L136 114 L130 136 C122 142 112 136 110 124 Z" />
        <Path d="M110 184 L138 176 L128 194 C120 198 112 194 110 184 Z" />
      </G>

      {/* Big magenta leaf, centre right */}
      <Path d="M132 100 C146 88 166 86 178 94 C170 108 152 114 140 108 C134 105 131 103 132 100 Z" fill="#8A00A8" />

      {/* Small tulips */}
      <G>
        <Path d="M166 132 C158 128 154 118 157 110 C163 115 166 123 166 132 Z" fill="#6040F0" />
        <Path d="M166 132 C174 128 178 118 175 110 C169 115 166 123 166 132 Z" fill="#5000C0" />
        <Path d="M118 164 C110 160 106 150 109 142 C115 147 118 155 118 164 Z" fill="#6040F0" />
        <Path d="M118 164 C126 160 130 150 127 142 C121 147 118 155 118 164 Z" fill="#5000C0" />
      </G>

      {/* Roses */}
      <G>
        <Circle cx="130" cy="82" r="12" fill="#5F26C7" />
        <Path d="M122 82 a8 8 0 1 1 8 8 a5 5 0 1 0 -5 -5 a2.5 2.5 0 1 1 2.5 2.5" fill="none" stroke="#EDE9FE" strokeWidth="2.4" strokeLinecap="round" />
        <Circle cx="152" cy="150" r="15" fill="#5F26C7" />
        <Path d="M142 150 a10 10 0 1 1 10 10 a6 6 0 1 0 -6 -6 a3 3 0 1 1 3 3" fill="none" stroke="#EDE9FE" strokeWidth="2.6" strokeLinecap="round" />
      </G>
    </Svg>
  );
}
