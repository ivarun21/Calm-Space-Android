import React from 'react';
import { ScrollView } from 'react-native';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';

interface ExpertMoodTabProps {
  moodHistory: { [key: string]: string };
  dailyMoodEntries: { [key: string]: any[] };
  todayMoodProgress: { completed: number, total: number };
}

export const ExpertMoodTab = ({
  moodHistory,
  dailyMoodEntries,
  todayMoodProgress
}: ExpertMoodTabProps) => {
  return (
    <ScrollView
      style={{ flex: 1, width: '100%' }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }}
      keyboardShouldPersistTaps="handled"
    >
      <MoodCalendar
        moodHistory={moodHistory}
        dailyMoodEntries={dailyMoodEntries}
        todayMoodProgress={todayMoodProgress}
      />
    </ScrollView>
  );
};
