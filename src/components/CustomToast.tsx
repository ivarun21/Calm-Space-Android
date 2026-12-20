// Calm toast: white rounded card, ink text, soft lavender shadow;
// green/pink/blue left edge by type. Our own design, never a
// system message.
import { BaseToast, ErrorToast, ToastConfigParams } from "react-native-toast-message";

const card = {
  width: "92%" as const,
  maxWidth: 560,
  alignSelf: "center" as const,
  backgroundColor: '#F7F0FE',
  borderRadius: 24,
  borderLeftWidth: 6,
  shadowColor: "#8B7AC8",
  shadowOpacity: 0.16,
  shadowRadius: 14,
  elevation: 8,
};

const toastConfig = {
  success: (props: ToastConfigParams<any>) => (
    <BaseToast
      {...props}
      style={{ ...card, borderLeftColor: "#3E9B63" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#171233" }}
      text2Style={{ textAlign: "center", color: "#4B4560" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
  error: (props: ToastConfigParams<any>) => (
    <ErrorToast
      {...props}
      style={{ ...card, borderLeftColor: "#9D174D" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#171233" }}
      text2Style={{ textAlign: "center", color: "#4B4560" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
  info: (props: ToastConfigParams<any>) => (
    <BaseToast
      {...props}
      style={{ ...card, borderLeftColor: "#2E6BD8" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#171233" }}
      text2Style={{ textAlign: "center", color: "#4B4560" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
};

export default toastConfig;
