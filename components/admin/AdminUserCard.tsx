import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { AdminUser } from '@/types/Admin';

interface AdminUserCardProps {
  user: AdminUser;
  /** Signed-in admin's id: their own card never offers a role change. */
  currentUserId?: string | null;
  onChangeTypePress: (user: AdminUser) => void;
  onRemoveAuthenticatorPress?: (user: AdminUser) => void;
  removingAuthenticator?: boolean;
  /** Shown only when this user has set up an authenticator. */
  hasAuthenticator?: boolean;
  blocked?: boolean;
  onToggleBlockPress?: (user: AdminUser) => void;
}

export const AdminUserCard: React.FC<AdminUserCardProps> = ({
  user, currentUserId, onChangeTypePress, onRemoveAuthenticatorPress, removingAuthenticator, hasAuthenticator, blocked, onToggleBlockPress,
}) => {
  // An admin's own role, and any ADMIN account's role, cannot be
  // changed from here (the server refuses it too): hide the button
  // and say why instead of offering an action that always fails.
  const isSelf = Boolean(currentUserId) && user.id === currentUserId;
  const roleChangeLocked = isSelf || user.type === 'ADMIN';
  const getTypeColor = (type: string) => {
    switch (type) {
      case 'STUDENT': return '#5B4BC4';
      case 'EXPERT': return '#2E6BD8';
      case 'PEER': return '#9D174D';
      default: return '#6E6A85';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return '#3E9B63';
      case 'pending': return '#C2610C';
      default: return '#9D174D';
    }
  };

  return (
    <View style={[styles.card, { borderLeftColor: user.request_status ? getStatusColor(user.request_status) : getTypeColor(user.type) }]}>
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(user.name || 'U').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
          <Text style={styles.userName} numberOfLines={2}>{user.name}</Text>
          <Text style={styles.userSub} numberOfLines={1}>User #{user.reg_no || '—'}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <View style={[styles.badge, { backgroundColor: getTypeColor(user.type) }]}>
            <Text style={styles.badgeText}>{user.type}</Text>
          </View>
          {!!user.request_status && (
            <View style={[styles.statusBadge, { backgroundColor: getStatusColor(user.request_status) }]}>
              <Text style={styles.statusText}>{user.request_status.toUpperCase()}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.detailsSection}>
        <Text style={styles.sectionTitle}>Registration</Text>
        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.label}>REG. NUMBER</Text>
            <Text style={styles.value} numberOfLines={2}>{user.reg_no || 'N/A'}</Text>
          </View>
          <View style={styles.col}>
            <Text style={styles.label}>PHONE</Text>
            <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{user.phone || 'N/A'}</Text>
          </View>
        </View>

        <View style={{ marginTop: 12 }}>
            <Text style={styles.sectionTitle}>Contact</Text>
            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.label}>EMAIL</Text>
                <Text style={styles.value} numberOfLines={2}>{user.email || 'N/A'}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>COURSE</Text>
                <Text style={styles.value} numberOfLines={2}>{user.course || 'N/A'}</Text>
              </View>
            </View>
        </View>

        {roleChangeLocked ? (
          <Text style={styles.roleLockedNote}>
            {isSelf
              ? 'This is your own account, so its user type cannot be changed here.'
              : 'Admin accounts cannot be changed to another user type here.'}
          </Text>
        ) : (
        <TouchableOpacity activeOpacity={0.85}
          style={styles.changeTypeButton}
          onPress={() => onChangeTypePress(user)}
          accessibilityRole="button"
          accessibilityLabel={`Change user type for ${user.name}, currently ${user.type}`}
        >
          <Text style={styles.changeTypeText}>Change User Type</Text>
          <View style={styles.currentTypeBadge}>
            <Text style={styles.currentTypeText}>Current: {user.type}</Text>
          </View>
        </TouchableOpacity>
        )}

        {onToggleBlockPress && user.type !== 'ADMIN' && (
          <TouchableOpacity activeOpacity={0.85}
            style={styles.blockButton}
            onPress={() => onToggleBlockPress(user)}
            accessibilityRole="button"
            accessibilityLabel={blocked ? `Unblock ${user.name}` : `Block ${user.name}`}
          >
            <Text style={styles.blockText}>{blocked ? 'Unblock User' : 'Block User'}</Text>
          </TouchableOpacity>
        )}

        {onRemoveAuthenticatorPress && hasAuthenticator && user.type !== 'ADMIN' && (
          <TouchableOpacity activeOpacity={0.85}
            style={[styles.removeAuthenticatorButton, removingAuthenticator && { opacity: 0.6 }]}
            onPress={() => onRemoveAuthenticatorPress(user)}
            disabled={removingAuthenticator}
            accessibilityRole="button"
            accessibilityLabel={`Remove authenticator for ${user.name}`}
            accessibilityState={{ disabled: Boolean(removingAuthenticator), busy: Boolean(removingAuthenticator) }}
          >
            <Text style={styles.removeAuthenticatorText}>
              {removingAuthenticator ? 'Removing...' : 'Remove Authenticator'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 4,
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  userName: {
    color: '#171233',
    fontWeight: 'bold',
    fontSize: 20,
    marginBottom: 2,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 8,
  },
  badgeText: {
    color: 'white',
    fontSize: 13,
    fontWeight: 'bold',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusText: {
    color: 'white',
    fontSize: 11,
    fontWeight: 'bold',
  },
  detailsSection: {
    backgroundColor: '#EFE9FB',
    borderRadius: 20,
    padding: 14,
  },
  sectionTitle: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  col: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  label: {
    color: '#4B4560',
    fontSize: 11,
    marginBottom: 2,
  },
  value: {
    color: '#171233',
    fontSize: 14,
    fontWeight: 'bold',
  },
  changeTypeButton: {
    backgroundColor: '#2E6BD8',
    minHeight: 48,
    flexWrap: 'wrap',
    rowGap: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 999,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeTypeText: {
    color: 'white',
    fontSize: 14,
    fontWeight: 'bold',
    marginRight: 8,
    flexShrink: 1,
  },
  currentTypeBadge: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
  },
  currentTypeText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  roleLockedNote: {
    color: '#4B4560',
    fontSize: 13,
    marginTop: 12,
    textAlign: 'center',
  },
  blockButton: {
    backgroundColor: '#FBDCE6',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 999,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockText: {
    color: '#9D174D',
    fontSize: 14,
    fontWeight: 'bold',
  },
  removeAuthenticatorButton: {
    backgroundColor: '#FBDCE6',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 999,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeAuthenticatorText: {
    color: '#9D174D',
    fontSize: 14,
    fontWeight: 'bold',
  },

  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#CDEED3', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { fontSize: 20, fontWeight: '800', color: '#2E6B3E' },
  userSub: { fontSize: 13, color: '#6E6A85', marginTop: 2 },
});
