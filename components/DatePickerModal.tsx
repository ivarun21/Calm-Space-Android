import { useState } from 'react';
import {
  Modal, Pressable, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface DatePickerModalProps {
  visible: boolean;
  title: string;
  /** Date shown selected when the calendar opens; null opens on today. */
  value: Date | null;
  onPick: (date: Date) => void;
  onClose: () => void;
}

/**
 * Small calendar date picker, same month-grid pattern as the mood
 * calendar. Future dates cannot be picked. English only, bright
 * surfaces like the rest of the app.
 */
export function DatePickerModal({
  visible, title, value, onPick, onClose,
}: DatePickerModalProps) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [month, setMonth] = useState(() => (value ?? today).getMonth());
  const [year, setYear] = useState(() => (value ?? today).getFullYear());

  // Open on the month of the already picked date, else this month.
  const [prevOpen, setPrevOpen] = useState({ visible, value });
  if (prevOpen.visible !== visible || prevOpen.value !== value) {
    setPrevOpen({ visible, value });
    if (visible) {
      const start = value ?? new Date();
      setMonth(start.getMonth());
      setYear(start.getFullYear());
    }
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);

  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();

  const goToPreviousMonth = () => {
    if (month === 0) { setMonth(11); setYear((y) => y - 1); }
    else setMonth((m) => m - 1);
  };
  const goToNextMonth = () => {
    if (isCurrentMonth) return;
    if (month === 11) { setMonth(0); setYear((y) => y + 1); }
    else setMonth((m) => m + 1);
  };
  // Date of birth ke liye saal seedha badlo: mahina-mahina peeche
  // jaakar 20 saal purani date chunna namumkin tha.
  const isCurrentYear = year >= today.getFullYear();
  const goToPreviousYear = () => setYear((y) => y - 1);
  const goToNextYear = () => {
    if (isCurrentYear) return;
    setYear((y) => y + 1);
    if (year + 1 === today.getFullYear() && month > today.getMonth()) {
      setMonth(today.getMonth());
    }
  };

  const isSelected = (day: number) => !!value
    && value.getFullYear() === year
    && value.getMonth() === month
    && value.getDate() === day;
  const isToday = (day: number) => today.getFullYear() === year
    && today.getMonth() === month
    && today.getDate() === day;
  const isFuture = (day: number) => new Date(year, month, day) > today;

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close calendar">
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{title}</Text>

          <View style={styles.monthRow}>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.navButton}
              onPress={goToPreviousYear}
              accessibilityRole="button"
              accessibilityLabel="Previous year"
            >
              <Ionicons name="chevron-back" size={16} color={'#5B4BC4'} />
              <Ionicons name="chevron-back" size={16} color={'#5B4BC4'} style={{ marginLeft: -10 }} />
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.navButton}
              onPress={goToPreviousMonth}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
            >
              <Ionicons name="chevron-back" size={20} color={'#5B4BC4'} />
            </TouchableOpacity>
            <Text style={[styles.monthLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{MONTH_NAMES[month]} {year}</Text>
            <TouchableOpacity activeOpacity={0.85}
              style={[styles.navButton, isCurrentMonth && styles.navDisabled]}
              onPress={goToNextMonth}
              disabled={isCurrentMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
            >
              <Ionicons
                name="chevron-forward"
                size={20}
                color={isCurrentMonth ? '#D9CFF5' : '#5B4BC4'}
              />
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.85}
              style={[styles.navButton, isCurrentYear && styles.navDisabled]}
              onPress={goToNextYear}
              disabled={isCurrentYear}
              accessibilityRole="button"
              accessibilityLabel="Next year"
              accessibilityState={{ disabled: isCurrentYear }}
            >
              <Ionicons name="chevron-forward" size={16} color={isCurrentYear ? '#D9CFF5' : '#5B4BC4'} />
              <Ionicons name="chevron-forward" size={16} color={isCurrentYear ? '#D9CFF5' : '#5B4BC4'} style={{ marginLeft: -10 }} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekRow}>
            {WEEK_DAYS.map((label) => (
              <Text key={label} style={[styles.weekLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((day, index) => {
              if (day === null) return <View key={`empty-${index}`} style={styles.cell} />;
              const future = isFuture(day);
              const selected = isSelected(day);
              return (
                <TouchableOpacity activeOpacity={0.85}
                  key={day}
                  style={styles.cell}
                  disabled={future}
                  onPress={() => onPick(new Date(year, month, day))}
                  accessibilityRole="button"
                  accessibilityLabel={`${day} ${MONTH_NAMES[month]} ${year}`}
                  accessibilityState={{ selected, disabled: future }}
                >
                  <View style={[
                    styles.dayCircle,
                    selected && styles.daySelected,
                    !selected && isToday(day) && styles.dayToday,
                  ]}>
                    <Text style={[
                      styles.dayText,
                      selected && styles.dayTextSelected,
                      future && styles.dayTextFuture,
                    , { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                      {day}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity activeOpacity={0.85}
            style={styles.cancel}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel date selection"
          >
            <Text style={[styles.cancelText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1, backgroundColor: 'rgba(23,18,51,0.45)',
    alignItems: 'center', justifyContent: 'center', padding: 20,
  },
  sheet: {
    width: '100%', maxWidth: 400, backgroundColor: '#F7F0FE',
    borderRadius: 28, padding: 20,
    shadowColor: '#8B7AC8', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  title: { fontSize: 16, fontWeight: '800', color: '#171233', marginBottom: 10 },
  monthRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 8,
  },
  monthLabel: { fontSize: 15, fontWeight: 'bold', color: '#171233' },
  navButton: {
    width: 44, height: 44, borderRadius: 24, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#EFE9FB',
    flexDirection: 'row',
  },
  navDisabled: { opacity: 0.5 },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekLabel: {
    width: '14.28%', textAlign: 'center', fontSize: 12,
    fontWeight: '600', color: '#4B4560',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  dayCircle: {
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
  },
  daySelected: { backgroundColor: '#2E6BD8' },
  dayToday: { borderWidth: 1, borderColor: '#2E6BD8' },
  dayText: { fontSize: 14, color: '#171233' },
  dayTextSelected: { color: '#fff', fontWeight: 'bold' },
  dayTextFuture: { color: '#4B4560' },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  cancelText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 15 },
});
