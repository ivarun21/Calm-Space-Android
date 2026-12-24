import { StyleSheet } from 'react-native';
import { Colors } from './Colors'; // Import the new color palette

// Default font family for the entire app
const defaultFontFamily = 'Tinos';

// Sirf wahi styles jo asal me use hote hain (Terms screen).
export const globalStyles = StyleSheet.create({
  title: {
    fontFamily: defaultFontFamily,
    fontSize: 24,
    fontWeight: 'bold',
    color: Colors.primary, // Deep purple for titles
  },
  body: {
    fontFamily: defaultFontFamily,
    fontSize: 16,
    color: Colors.text, // Dark purple text
  },
});
