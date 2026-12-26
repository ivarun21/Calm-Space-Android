import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { AdminUser } from '@/types/Admin';
import { Ionicons } from '@expo/vector-icons';

interface UserTypeModalProps {
  visible: boolean;
  user: AdminUser | null;
  changingType: boolean;
  onClose: () => void;
  onTypeSelect: (type: string) => void;
}

export const UserTypeModal: React.FC<UserTypeModalProps> = ({
  visible,
  user,
  changingType,
  onClose,
  onTypeSelect
}) => {
  // Pehle type chuno, phir pakka karo: galti se tap ho jaaye to
  // role turant nahi badlega. Cancel list par wapas le jata hai.
  const [pendingType, setPendingType] = useState<string | null>(null);

  // Modal band ho, dusra user aaye, ya role sach mein badal jaaye
  // to confirm wala step saaf karke list par wapas aao.
  const [prevTarget, setPrevTarget] = useState({ visible, userId: user?.id });
  if (prevTarget.visible !== visible || prevTarget.userId !== user?.id) {
    setPrevTarget({ visible, userId: user?.id });
    setPendingType(null);
  }
  if (pendingType && !changingType && user?.type === pendingType) {
    setPendingType(null);
  }

  if (!user) return null;

  // Admin yahan se nahi banta: sirf ek admin hai, database bhi rokta hai.
  const userTypes = ['STUDENT', 'PEER', 'EXPERT'];

  const consequence = (type: string): string => {
    switch (type) {
      case 'PEER':
        return 'They will have student access and will also be able to schedule sessions.';
      case 'EXPERT':
        return 'They will be able to manage students and peers.';
      default:
        return 'They will have student access only.';
    }
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent
      visible={visible}
      transparent={true}
      animationType="none"
      onRequestClose={() => { if (!changingType) onClose(); }}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          <ScrollView showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="swap-horizontal-outline" size={20} color="#171233" /> Change User Type</Text>

          {pendingType ? (
            <>
              <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Change <Text style={[styles.highlight, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.name}</Text> from{' '}
                <Text style={[styles.highlightType, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.type}</Text> to{' '}
                <Text style={[styles.highlightType, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{pendingType}</Text>?
                {'\n'}
                {consequence(pendingType)}
              </Text>

              <TouchableOpacity activeOpacity={0.85}
                style={[styles.confirmBtn, changingType && { opacity: 0.6 }]}
                onPress={() => onTypeSelect(pendingType)}
                disabled={changingType}
                accessibilityRole="button"
                accessibilityLabel={`Yes, change ${user.name} to ${pendingType}`}
                accessibilityState={{ disabled: changingType, busy: changingType }}
              >
                <Text style={[styles.confirmBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Yes, Change Type</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Change type for: <Text style={[styles.highlight, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.name}</Text>
                {'\n'}
                Current type: <Text style={[styles.highlightType, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.type}</Text>
              </Text>

              <View style={styles.optionsContainer}>
                {userTypes.map((type) => (
                  <TouchableOpacity activeOpacity={0.85}
                    key={type}
                    style={[
                      styles.optionBtn,
                      user.type === type && styles.activeOptionBtn
                    ]}
                    onPress={() => setPendingType(type)}
                    disabled={changingType || user.type === type}
                    accessibilityRole="button"
                    accessibilityLabel={user.type === type ? `${type}, current type` : `Choose ${type} for ${user.name}`}
                    accessibilityState={{ disabled: changingType || user.type === type, selected: user.type === type, busy: changingType }}
                  >
                    <View style={styles.optionRow}>
                      <Text style={styles.optionEmoji}>
                        <Ionicons name={type === 'STUDENT' ? 'school-outline' : type === 'PEER' ? 'people-outline' : type === 'EXPERT' ? 'medkit-outline' : 'shield-outline'} size={22} color="#5B4BC4" />
                      </Text>
                      <Text style={[styles.optionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{type}</Text>
                    </View>
                    {user.type === type && (
                      <Text style={[styles.currentLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="checkmark" size={14} color="#5E9C76" /> Current</Text>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          {changingType && (
            <View style={styles.loadingRow}>
              <ActivityIndicator color="#5B4BC4" accessibilityLabel="Updating user type" />
              <Text style={[styles.loadingText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Updating user type...</Text>
            </View>
          )}

          <TouchableOpacity activeOpacity={0.85}
            style={styles.cancelBtn}
            onPress={() => { if (pendingType) setPendingType(null); else onClose(); }}
            disabled={changingType}
            accessibilityRole="button"
            accessibilityLabel={pendingType ? 'Cancel and go back to the list' : 'Cancel'}
            accessibilityState={{ disabled: changingType, busy: changingType }}
          >
            <Text style={[styles.cancelBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  container: {
    backgroundColor: '#F7F0FE',
    borderRadius: 28,
    padding: 24,
    width: '90%',
    maxWidth: 400,
    maxHeight: '90%',
    elevation: 6,
    shadowColor: '#8B7AC8', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 8 },
  },
  title: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: '#4B4560',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
  },
  highlight: {
    color: '#171233',
    fontWeight: 'bold',
  },
  highlightType: {
    color: '#5B4BC4',
    fontWeight: 'bold',
  },
  optionsContainer: {
    marginBottom: 20,
  },
  optionBtn: {
    backgroundColor: '#EFE9FB',
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 999,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#D9CFF5',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activeOptionBtn: {
    backgroundColor: '#E7E4FB',
    borderColor: '#5B4BC4',
    elevation: 2,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
  },
  optionEmoji: {
    fontSize: 20,
    marginRight: 12,
  },
  optionText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
  },
  currentLabel: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: 'bold',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 16,
  },
  loadingText: {
    color: '#5B4BC4',
    textAlign: 'center',
    fontSize: 14,
  },
  confirmBtn: {
    backgroundColor: '#2E6BD8',
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    marginBottom: 12,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  cancelBtn: {
    backgroundColor: '#FBDCE6',
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
  },
  cancelBtnText: {
    color: '#9D174D',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
});
