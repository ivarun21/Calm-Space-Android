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
      <TouchableOpacity
        style={[styles.statBox, userTypeFilter === 'STUDENT' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'STUDENT' ? null : 'STUDENT')}
        accessibilityRole="button"
        accessibilityLabel={`Students, ${stats.studentCount}`}
        accessibilityState={{ selected: userTypeFilter === 'STUDENT' }}
      >
        <Text style={[styles.statValue, { color: '#1e90ff' }]} numberOfLines={1} adjustsFontSizeToFit>{stats.studentCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>Students</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.statBox, userTypeFilter === 'EXPERT' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'EXPERT' ? null : 'EXPERT')}
        accessibilityRole="button"
        accessibilityLabel={`Experts, ${stats.expertCount}`}
        accessibilityState={{ selected: userTypeFilter === 'EXPERT' }}
      >
        <Text style={[styles.statValue, { color: '#7B1FA2' }]} numberOfLines={1} adjustsFontSizeToFit>{stats.expertCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>Experts</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.statBox, userTypeFilter === 'PEER' && styles.activeStatBox]}
        onPress={() => onFilterPress(userTypeFilter === 'PEER' ? null : 'PEER')}
        accessibilityRole="button"
        accessibilityLabel={`Peers, ${stats.peerCount}`}
        accessibilityState={{ selected: userTypeFilter === 'PEER' }}
      >
        <Text style={[styles.statValue, { color: '#8b5cf6' }]} numberOfLines={1} adjustsFontSizeToFit>{stats.peerCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>Peers</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.statBox, userTypeFilter === null && styles.activeStatBox]}
        onPress={() => onFilterPress(null)}
        accessibilityRole="button"
        accessibilityLabel={`All users, ${stats.totalCount}`}
        accessibilityState={{ selected: userTypeFilter === null }}
      >
        <Text style={[styles.statValue, { color: '#2ecc71' }]} numberOfLines={1} adjustsFontSizeToFit>{stats.totalCount}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>All Users</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
    backgroundColor: '#111',
    borderRadius: 12,
    padding: 16,
  },
  statBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  activeStatBox: {
    backgroundColor: 'rgba(255, 179, 71, 0.1)',
    borderWidth: 2,
    borderColor: '#EC407A',
  },
  statValue: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  statLabel: {
    color: 'white',
    fontSize: 12,
  },
});
