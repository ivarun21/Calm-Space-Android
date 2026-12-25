import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { getTodayKey } from '@/hooks/useMoodTracking';
import { MoodGrid } from '@/components/student/MoodGrid';
import { MoodIcon, moodKindForEmoji, moodLabelForEmoji } from '@/components/student/MoodIcon';
import Svg, { Circle as SvgCircle, Polyline } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '@/lib/appAlert';
import { moodRecommendation } from '@/lib/moodRecommendation';
import { MoodInsightsCard } from '@/components/student/MoodInsightsCard';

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
  const [changeTarget, setChangeTarget] = useState<{ id: string; notes?: string } | null>(null);
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [selectedDay, setSelectedDay] = useState<number>(new Date().getDate());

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

  // Tapping a day only selects it; the reflection card below shows
  // that day and carries the edit/delete actions. No popup.

  const calendar = generateCalendar();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Month navigation must roll the year over (Dec -> Jan is next year).
  // Aaj ke sabse taaza mood par sujhaav, calendar ke upar.
  const todayEntries = [...(dailyMoodEntries[getTodayKey()] ?? [])]
    .sort((a: any, b: any) => String(a.time ?? '').localeCompare(String(b.time ?? '')));
  const latestToday = todayEntries[todayEntries.length - 1];
  const recommendation = moodRecommendation(latestToday?.label || latestToday?.emoji || moodHistory[getTodayKey()]);

  const now = new Date();
  const isCurrentMonth = currentYear === now.getFullYear() && currentMonth === now.getMonth();
  // Month change clamps the selected day into the new month (Jan 31
  // -> Feb 28/29, never "February 31") and never lands in the future.
  const changeMonth = (delta: number) => {
    const target = new Date(currentYear, currentMonth + delta, 1);
    if (target > new Date(now.getFullYear(), now.getMonth(), 1)) return;
    const daysInTarget = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    const inCurrentMonth = target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth();
    setCurrentMonth(target.getMonth());
    setCurrentYear(target.getFullYear());
    setSelectedDay((day) => Math.min(day, daysInTarget, inCurrentMonth ? now.getDate() : daysInTarget));
  };
  const goToPreviousMonth = () => changeMonth(-1);
  const goToNextMonth = () => changeMonth(1);

  // Design pastel circles per mood; score only for the real weekly trend.
  const MOOD_STYLE: Record<string, { bg: string; score: number }> = {
    '😄': { bg: '#D3E2F7', score: 5 }, '🙂': { bg: '#DCE8D8', score: 4 },
    '😐': { bg: '#F7F0D3', score: 3 }, '🥱': { bg: '#EFE9FB', score: 3 },
    '😔': { bg: '#F7E3D3', score: 2 }, '😰': { bg: '#F6D5D5', score: 2 },
    '😖': { bg: '#F6D5D5', score: 1 }, '😡': { bg: '#F3C6C6', score: 1 },
  };
  const clampedSelectedDay = Math.min(selectedDay, new Date(currentYear, currentMonth + 1, 0).getDate());
  const selectedKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(clampedSelectedDay).padStart(2, '0')}`;
  const selectedEntries = [...(dailyMoodEntries[selectedKey] ?? [])]
    .sort((a: any, b: any) => String(a.time ?? '').localeCompare(String(b.time ?? '')));
  const selectedMood = moodHistory[selectedKey] || selectedEntries[selectedEntries.length - 1]?.emoji || '';
  const lastSelectedEntry = selectedEntries[selectedEntries.length - 1];
  const isSelectedToday = selectedKey === getTodayKey();
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const emoji = moodHistory[key] || '';
    return { label: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()], score: MOOD_STYLE[emoji]?.score ?? null };
  });
  const trendPoints = weekDays.map((d, i) => d.score === null ? null : `${20 + i * 43},${78 - d.score * 13}`).filter(Boolean).join(' ');

  return (
    <View style={{ backgroundColor: '#F7F0FE', borderRadius: 28, paddingVertical: 20, paddingHorizontal: 20, width: '92%', maxWidth: 560, alignSelf: 'center', shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 }}>
      {/* Title poori chaudaai par ek line; month wale button
          neeche apni row mein, taaki chhote phone par title
          wrap ya kata na ho. */}
      <View style={{ marginBottom: 10 }}>
        <Text style={{ color: '#171233', fontSize: 19, fontWeight: '800', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mood History Calendar</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, marginTop: 2 }}>
          <TouchableOpacity onPress={goToPreviousMonth} style={{ minWidth: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={18} color="#171233" />
          </TouchableOpacity>
          <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{monthNames[currentMonth]} {currentYear}</Text>
          <TouchableOpacity onPress={goToNextMonth} disabled={isCurrentMonth} style={{ minWidth: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: isCurrentMonth ? 0.3 : 1 }} accessibilityRole="button" accessibilityLabel="Next month" accessibilityState={{ disabled: isCurrentMonth }}>
            <Ionicons name="chevron-forward" size={18} color="#171233" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ flexDirection: 'row', width: '100%', marginBottom: 8 }}>
        {['S','M','T','W','T','F','S'].map((d, i) => (
          <Text key={i} style={{ width: '14.28%', textAlign: 'center', fontSize: 12, color: '#4B4560', fontWeight: '600' }}>{d}</Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: '100%' }}>
        {calendar.map((day, index) => {
          const dateKey = day ? `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
          const isToday = !!day && dateKey === getTodayKey();
          const isFuture = !!day && dateKey > getTodayKey();
          const mood = day ? getMoodForDate(day) : '';
          const selected = day === clampedSelectedDay;
          return (
            <View key={index} style={{ width: '14.28%', alignItems: 'center', marginBottom: 8 }}>
              {day ? (
                <TouchableOpacity activeOpacity={0.85}
                  disabled={isFuture}
                  style={{ width: '92%', aspectRatio: 1, maxWidth: 44, maxHeight: 44, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: selected ? '#2E6BD8' : (MOOD_STYLE[mood]?.bg ?? '#F1EAF9'),
                    borderWidth: isToday && !selected ? 2 : 0, borderColor: '#2E6BD8', opacity: isFuture ? 0.35 : 1 }}
                  onPress={() => setSelectedDay(day)}
                  accessibilityRole="button"
                  accessibilityLabel={`${day} ${monthNames[currentMonth]} ${currentYear}${mood ? `, mood ${moodLabelForEmoji(mood)}` : ', no mood recorded'}${isToday ? ', today' : ''}`}
                  accessibilityState={{ selected, disabled: isFuture }}
                >
                  <Text style={{ fontSize: 15, fontWeight: selected ? '800' : '600', color: selected ? '#FFFFFF' : '#4B4560' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{day}</Text>
                  {!!mood && <MoodIcon kind={moodKindForEmoji(mood)} size={14} />}
                </TouchableOpacity>
              ) : <View style={{ width: '92%', aspectRatio: 1, maxWidth: 44, maxHeight: 44 }} />}
            </View>
          );
        })}
      </View>

      {/* Not one accessible group: the edit/delete buttons inside
          must stay separately reachable. */}
      <View
        style={{ width: '100%', backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginTop: 10, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 }}>
        <Text style={{ fontSize: 11, letterSpacing: 1.2, color: '#4B4560', fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>DAILY REFLECTION</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 8 }}>
          <Text style={{ fontSize: 19, fontWeight: '800', color: '#171233', flex: 1 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{monthNames[currentMonth]} {clampedSelectedDay}</Text>
          {!!selectedMood && (<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><MoodIcon kind={moodKindForEmoji(selectedMood)} size={20} /><Text style={{ fontSize: 13, color: '#171233', fontWeight: '600' }}>{selectedEntries[selectedEntries.length - 1]?.label ?? moodLabelForEmoji(selectedMood)}</Text></View>)}
        </View>
        <Text style={{ fontSize: 14, color: '#4B4560', lineHeight: 20, marginTop: 8 }}>
          {selectedEntries.length
            ? selectedEntries.map((e: any) => `${e.label} at ${e.time}${e.notes ? ` — ${e.notes}` : ''}`).join('\n')
            : 'No mood entries for this day yet.'}
        </Text>
        {isSelectedToday && (
          <Text style={{ fontSize: 13, color: '#5B4BC4', lineHeight: 19, marginTop: 10 }}>
            Today&apos;s suggestion: {recommendation.title} — {recommendation.suggestion}
          </Text>
        )}
        {!!lastSelectedEntry?.id && (onUpdateEntry || onDeleteEntry) && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            {!!onUpdateEntry && (
              <TouchableOpacity
                onPress={() => setChangeTarget({ id: lastSelectedEntry.id, notes: lastSelectedEntry.notes ?? '' })}
                accessibilityRole="button" accessibilityLabel="Edit last mood entry"
                style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
                <Text style={{ color: '#5B4BC4', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit last</Text>
              </TouchableOpacity>
            )}
            {!!onDeleteEntry && (
              <TouchableOpacity
                onPress={() => {
                  Alert.alert('Delete this entry?', 'This mood entry will be removed. This cannot be undone.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => { void onDeleteEntry(lastSelectedEntry.id); } },
                  ]);
                }}
                accessibilityRole="button" accessibilityLabel="Delete last mood entry"
                style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: '#FBDCE6', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
                <Text style={{ color: '#B3261E', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete last</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <View style={{ width: '100%', backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginTop: 16, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Weekly Trend</Text>
          <Text style={{ fontSize: 12, color: '#4B4560' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{weekDays[6].score ? 'Today' : 'Last 7 days'}</Text>
        </View>
        {trendPoints ? (
          <Svg width="100%" height={92} viewBox="0 0 300 92">
            <Polyline points={trendPoints} fill="none" stroke="#E8A33D" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {weekDays.map((d, i) => d.score === null ? null : (
              <SvgCircle key={i} cx={20 + i * 43} cy={78 - d.score * 13} r={4} fill="#FFFFFF" stroke="#2E6BD8" strokeWidth={2} />
            ))}
          </Svg>
        ) : <Text style={{ fontSize: 14, color: '#4B4560', marginTop: 14 }}>Check in this week to see your trend.</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {weekDays.map((d, i) => <Text key={i} style={{ fontSize: 11, color: '#4B4560', width: 36, textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{d.label}</Text>)}
        </View>
      </View>
      <MoodInsightsCard dailyMoodEntries={dailyMoodEntries} />
      <Modal statusBarTranslucent navigationBarTranslucent visible={!!changeTarget} transparent animationType="none" onRequestClose={() => setChangeTarget(null)}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(23, 18, 51, 0.45)', padding: 20 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setChangeTarget(null)} accessibilityRole="button" accessibilityLabel="Close change mood" />
          <View style={{ backgroundColor: '#F7F0FE', borderRadius: 25, padding: 18, width: '100%', maxWidth: 360, maxHeight: '88%', borderWidth: 1, borderColor: '#E7E4FB' }}>
            <Text style={{ fontSize: 20, fontWeight: 'bold', color: '#171233', textAlign: 'center', marginBottom: 4 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change mood</Text>
            <Text style={{ fontSize: 13, color: '#4B4560', textAlign: 'center', marginBottom: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Pick the corrected mood.</Text>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            <MoodGrid onSelect={(mood) => {
              const target = changeTarget;
              setChangeTarget(null);
              if (target && onUpdateEntry) void onUpdateEntry(target.id, mood.emoji, target.notes ?? '');
            }} />
            </ScrollView>
            <TouchableOpacity onPress={() => setChangeTarget(null)} accessibilityRole="button" accessibilityLabel="Cancel" style={{ minHeight: 44, justifyContent: 'center', marginTop: 8 }}>
              <Text style={{ color: '#5B4BC4', fontWeight: 'bold', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};
