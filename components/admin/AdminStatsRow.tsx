import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { UserStatistics } from '@/types/Admin';

interface AdminStatsRowProps {
  stats: UserStatistics;
  userTypeFilter: string | null;
  onFilterPress: (filter: string | null) => void;
}

export const AdminStatsRow: React.FC<AdminStatsRowProps> = ({ stats, userTypeFilter, onFilterPress }) => {
  return (
    <View style={styles.statsContainer}>
      <TouchableOpacity activeOpacity={0.85}
        style={[styles.statBox, userTypeFilter === 'STUDENT' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'STUDENT' ? null : 'STUDENT')}
        accessibilityRole="button"
        accessibilityLabel={`Students, ${stats.studentCount}`}
        accessibilityState={{ selected: userTypeFilter === 'STUDENT' }}
      >
        <Text style={[styles.statValue, { color: '#5B4BC4' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{stats.studentCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>Students</Text>
      </TouchableOpacity>

      <TouchableOpacity activeOpacity={0.85}
        style={[styles.statBox, userTypeFilter === 'EXPERT' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'EXPERT' ? null : 'EXPERT')}
        accessibilityRole="button"
        accessibilityLabel={`Experts, ${stats.expertCount}`}
        accessibilityState={{ selected: userTypeFilter === 'EXPERT' }}
      >
        <Text style={[styles.statValue, { color: '#2E6BD8' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{stats.expertCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>Experts</Text>
      </TouchableOpacity>

      <TouchableOpacity activeOpacity={0.85}
        style={[styles.statBox, userTypeFilter === 'PEER' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'PEER' ? null : 'PEER')}
        accessibilityRole="button"
        accessibilityLabel={`Peers, ${stats.peerCount}`}
        accessibilityState={{ selected: userTypeFilter === 'PEER' }}
      >
        <Text style={[styles.statValue, { color: '#9D174D' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{stats.peerCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>Peers</Text>
      </TouchableOpacity>

      <TouchableOpacity activeOpacity={0.85}
        style={[styles.statBox, userTypeFilter === 'ADMIN' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'ADMIN' ? null : 'ADMIN')}
        accessibilityRole="button"
        accessibilityLabel={`Admin, ${stats.adminCount}`}
        accessibilityState={{ selected: userTypeFilter === 'ADMIN' }}
      >
        <Text style={[styles.statValue, { color: '#B45309' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{stats.adminCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>Admin</Text>
      </TouchableOpacity>

      <TouchableOpacity activeOpacity={0.85}
        style={[styles.statBox, userTypeFilter === null && styles.activeStatBox]}
        onPress={() => onFilterPress(null)}
        accessibilityRole="button"
        accessibilityLabel={`All users, ${stats.totalCount}`}
        accessibilityState={{ selected: userTypeFilter === null }}
      >
        <Text style={[styles.statValue, { color: '#3E9B63' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{stats.totalCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>All Users</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#D9CFF5',
    borderRadius: 26,
    padding: 16,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  statBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 999,
  },
  activeStatBox: {
    backgroundColor: '#E7E4FB',
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  statValue: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  statLabel: {
    color: '#4B4560',
    fontWeight: '600',
    fontSize: 12,
  },
});
