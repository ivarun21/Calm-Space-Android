import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DatePickerModal } from '@/components/DatePickerModal';

export type DateFieldFormat = 'DD/MM/YYYY' | 'YYYY-MM-DD';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDateFieldValue(date: Date, format: DateFieldFormat): string {
  const d = pad(date.getDate());
  const m = pad(date.getMonth() + 1);
  const y = date.getFullYear();
  return format === 'DD/MM/YYYY' ? `${d}/${m}/${y}` : `${y}-${m}-${d}`;
}

export function parseDateFieldValue(
  value: string,
  format: DateFieldFormat,
): Date | null {
  const text = value.trim();
  const match = format === 'DD/MM/YYYY'
    ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
    : /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [day, month, year] = format === 'DD/MM/YYYY'
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : [Number(match[3]), Number(match[2]), Number(match[1])];
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) return null;
  return date;
}

/**
 * Date wala input box (Varun, 21 Dec 2026): box par click karte
 * hi calendar khulta hai, haath se date type nahi karni padti.
 * Value wahi purane format mein rehti hai jo screen pehle se
 * use karti thi, isliye save/verify ka flow bilkul nahi badla.
 */
export function DateField({
  label,
  value,
  onChange,
  format = 'DD/MM/YYYY',
  placeholder,
  style,
  initialYearsAgo = 0,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  format?: DateFieldFormat;
  placeholder?: string;
  style?: ViewStyle;
  /** Khali value par calendar itne saal peeche khule (DOB ke liye). */
  initialYearsAgo?: number;
}) {
  const [open, setOpen] = useState(false);
  const picked = parseDateFieldValue(value, format);
  const initial = picked ?? (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - initialYearsAgo);
    return d;
  })();

  return (
    <View>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, open calendar`}
        style={[styles.box, style]}
      >
        <Text style={[styles.text, !value && styles.placeholder, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          {value || placeholder || format}
        </Text>
        <Ionicons name="calendar-outline" size={20} color="#5B4BC4" />
      </TouchableOpacity>
      <DatePickerModal
        visible={open}
        title={`Select ${label}`}
        value={initial}
        onPick={(date) => {
          onChange(formatDateFieldValue(date, format));
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28,
    paddingHorizontal: 16, minHeight: 56, backgroundColor: '#F7F0FE',
    marginBottom: 10, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between',
  },
  text: { color: '#171233', fontSize: 15 },
  placeholder: { color: '#6E6A85' },
});
