// All moods in fixed rows (3 + 3 + 2) so every mood is visible at
// once — no scrolling, no half-hidden row. Used by the check-in
// modal and the calendar's change-mood picker, student and expert.
import { Text, TouchableOpacity, View } from 'react-native';
import { MOOD_EMOJIS } from '@/hooks/useMoodTracking';
import { MoodIcon, moodKindForLabel } from '@/components/student/MoodIcon';

export type MoodOption = (typeof MOOD_EMOJIS)[number];

const ROWS: MoodOption[][] = [
  MOOD_EMOJIS.slice(0, 3),
  MOOD_EMOJIS.slice(3, 6),
  MOOD_EMOJIS.slice(6, 8),
];

interface MoodGridProps {
  selectedEmoji?: string | null;
  disabled?: boolean;
  onSelect: (mood: MoodOption) => void;
}

export function MoodGrid({ selectedEmoji, disabled, onSelect }: MoodGridProps) {
  return (
    <View style={{ width: '100%' }}>
      {ROWS.map((row, rowIndex) => (
        <View
          key={rowIndex}
          style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: rowIndex < ROWS.length - 1 ? 10 : 0 }}
        >
          {row.map((mood) => {
            const isSelected = selectedEmoji === mood.emoji;
            return (
              <TouchableOpacity
                key={mood.emoji}
                style={{
                  flex: row.length === 2 ? 0.32 : 1,
                  minHeight: 76,
                  paddingVertical: 10,
                  paddingHorizontal: 4,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 20,
                  borderWidth: 2,
                  borderColor: isSelected ? '#8B7AC8' : '#EFE9FB',
                  backgroundColor: isSelected ? '#E7E4FB' : '#FFFFFF',
                  shadowColor: '#8B7AC8',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.12,
                  shadowRadius: 3,
                  elevation: 2,
                }}
                onPress={() => onSelect(mood)}
                disabled={disabled}
                accessibilityState={{ disabled: !!disabled, selected: isSelected }}
                accessibilityRole="button"
                accessibilityLabel={`Select ${mood.label} mood`}
              >
                <MoodIcon kind={moodKindForLabel(mood.label)} size={40} />
                <Text style={{ fontSize: 12, textAlign: 'center', marginTop: 4, color: '#171233', fontWeight: '600' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {mood.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}
