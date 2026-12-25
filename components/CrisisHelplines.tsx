import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CRISIS_HELPLINES, crisisHelplineTelUrl } from '@/lib/crisisHelplines';
import { callHelpline } from '@/lib/callHelpline';

/**
 * Pinned crisis numbers for the SOS screens: 112,
 * Tele-MANAS 14416 and KIRAN, each one tap to call. Rendered above
 * the longer helpline list so help is visible without scrolling.
 */
export default function CrisisHelplines() {
  return (
    <View style={styles.container}>
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>In crisis? Call now</Text>
      {CRISIS_HELPLINES.map((helpline) => (
        <TouchableOpacity
          key={helpline.id}
          onPress={() => void callHelpline(crisisHelplineTelUrl(helpline), helpline.displayNumber, helpline.name)}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel={`Call ${helpline.name} on ${helpline.displayNumber}`}
        >
          <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.name}</Text>
          <Text style={[styles.number, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpline.displayNumber}</Text>
          <Text style={styles.description}>{helpline.description}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '90%',
    maxWidth: 560,
    alignItems: 'center',
    marginBottom: 20,
  },
  heading: {
    color: '#171233',
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  button: {
    width: '100%',
    minHeight: 56,
    marginBottom: 12,
    padding: 16,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: '#F3C6D8',
  },
  name: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  number: {
    color: '#9D174D',
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  description: {
    color: '#4B4560',
    fontSize: 13,
    textAlign: 'center',
  },
});
