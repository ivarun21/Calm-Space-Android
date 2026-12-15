import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Colors } from '@/constants/Colors';
import { countCompletedMoodSlots } from '@/lib/moodSafety';
import { getTodayKey, MOOD_EMOJIS } from '@/hooks/useMoodTracking';
import { Alert } from '@/lib/appAlert';

interface MoodCalendarProps {
  moodHistory: { [key: string]: string };
  dailyMoodEntries: { [key: string]: any[] };
  todayMoodProgress: { completed: number, total: number };
  onUpdateEntry?: (id: string, emoji: string, note?: string) => Promise<boolean>;
  onDeleteEntry?: (id: string) => Promise<boolean>;
}

export const MoodCalendar = ({
  moodHistory,
  dailyMoodEntries,
  todayMoodProgress, onUpdateEntry, onDeleteEntry
}: MoodCalendarProps) => {
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());

  const generateCalendar = () => {
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const calendar: (number | null)[] = [];

    for (let i = 0; i < firstDay; i++) calendar.push(null);
    for (let day = 1; day <= daysInMonth; day++) calendar.push(day);

    return calendar;
  };

  const getMoodForDate = (day: number | null): string => {
    if (day === null) return '';
    const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return moodHistory[dateKey] || '';
  };

  const handleCalendarPress = (day: number) => {
    const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayEntries = dailyMoodEntries[dateKey];

    if (dayEntries && dayEntries.length > 0) {
      // Time order, and progress counts distinct slots, not raw rows.
      const sortedEntries = [...dayEntries].sort((a: any, b: any) =>
        String(a.time ?? '').localeCompare(String(b.time ?? '')));
      let entriesText = `📊 Mood check-ins for this day (${countCompletedMoodSlots(sortedEntries)}/6):\n\n`;
      sortedEntries.forEach((entry: any, index: number) => {
        entriesText += `${index + 1}. ${entry.emoji} ${entry.label} at ${entry.time}${entry.notes ? ` — ${entry.notes}` : ''}\n`;
      });

      const last = sortedEntries[sortedEntries.length - 1];
      const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [{ text: 'Close', style: 'cancel' }];
      if (last?.id && onUpdateEntry) {
        buttons.push({ text: 'Edit last', onPress: () => {
          Alert.alert('Change mood', 'Pick the corrected mood for the last entry.', [
            ...MOOD_EMOJIS.slice(0, 4).map((m) => ({ text: `${m.emoji} ${m.label}`, onPress: () => { void onUpdateEntry(last.id, m.emoji, last.notes ?? ''); } })),
            { text: 'More…', onPress: () => Alert.alert('Change mood', 'Pick the corrected mood.', [
              ...MOOD_EMOJIS.slice(4).map((m) => ({ text: `${m.emoji} ${m.label}`, onPress: () => { void onUpdateEntry(last.id, m.emoji, last.notes ?? ''); } })),
              { text: 'Cancel', style: 'cancel' as const },
            ]) },
          ]);
        } });
      }
      if (last?.id && onDeleteEntry) {
        buttons.push({ text: 'Delete last', style: 'destructive', onPress: () => { void onDeleteEntry(last.id); } });
      }
      Alert.alert(`📅 ${dateKey}`, entriesText, buttons);
    } else {
      Alert.alert(`📅 ${dateKey}`, "No mood entries found for this date.");
    }
  };

  const calendar = generateCalendar();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Month navigation must roll the year over (Dec -> Jan is next year).
  const goToPreviousMonth = () => {
    if (currentMonth === 0) { setCurrentMonth(11); setCurrentYear(prev => prev - 1); }
    else setCurrentMonth(prev => prev - 1);
  };
  const goToNextMonth = () => {
    if (currentMonth === 11) { setCurrentMonth(0); setCurrentYear(prev => prev + 1); }
    else setCurrentMonth(prev => prev + 1);
  };

  return (
    <View style={{ alignItems: 'center', backgroundColor: Colors.backgroundLight, borderRadius: 20, margin: 10, paddingVertical: 20, paddingHorizontal: 8, borderWidth: 1, borderColor: Colors.border, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <Text style={{ color: Colors.text, fontSize: 32, fontWeight: 'bold', marginBottom: 10, maxWidth: '100%' }} numberOfLines={1} adjustsFontSizeToFit>Mood Calendar</Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15, width: '100%', justifyContent: 'center' }}>
        <TouchableOpacity
          onPress={goToPreviousMonth}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
        >
          <Text style={{ fontSize: 24 }}>‹</Text>
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '600', flex: 1, maxWidth: 220, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
          {monthNames[currentMonth]} {currentYear}
        </Text>
        <TouchableOpacity
          onPress={goToNextMonth}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Next month"
        >
          <Text style={{ fontSize: 24 }}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
        {calendar.map((day, index) => {
          const isToday = day && `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` === getTodayKey();
          return (
            <TouchableOpacity
              key={index}
              style={{
                // 7 columns that shrink on narrow screens instead of overflowing.
                width: '12.2%', minHeight: 55, alignItems: 'center', justifyContent: 'center', margin: '0.55%',
                backgroundColor: isToday ? Colors.accent + '30' : Colors.white,
                borderRadius: 12, borderWidth: 1, borderColor: isToday ? Colors.primary : Colors.border
              }}
              onPress={() => day && handleCalendarPress(day)}
              disabled={!day}
              accessible={!!day}
              accessibilityRole={day ? 'button' : undefined}
              accessibilityLabel={day ? `${day} ${monthNames[currentMonth]} ${currentYear}${getMoodForDate(day) ? `, mood ${getMoodForDate(day)}` : ', no mood recorded'}${isToday ? ', today' : ''}` : undefined}
              accessibilityState={{ selected: !!isToday }}
            >
              {day && (
                <>
                  <Text style={{ fontSize: 18 }}>{getMoodForDate(day)}</Text>
                  <Text style={{ fontSize: 11 }}>{day}</Text>
                </>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};
