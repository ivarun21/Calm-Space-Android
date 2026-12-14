import { BaseToast, ErrorToast, ToastConfigParams } from "react-native-toast-message";


const toastConfig = {
  success: (props: ToastConfigParams<any>) => (
    <BaseToast
      {...props}
      style={{ borderLeftColor: "green", width: "92%", maxWidth: 560, alignSelf: "center" }}
      contentContainerStyle={{ paddingHorizontal: 15, justifyContent: "center" }}
      text1Style={{
        fontSize: 18,
        textAlign: "center",
        fontWeight: "bold",
      }}
      text2Style={{
        textAlign: "center",
      }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
  error: (props: ToastConfigParams<any>) => (
    <ErrorToast
      {...props}
      style={{ borderLeftColor: "red", width: "92%", maxWidth: 560, alignSelf: "center" }}
      contentContainerStyle={{ paddingHorizontal: 15, justifyContent: "center" }}
      text1Style={{
        fontSize: 18,
        textAlign: "center",
        fontWeight: "bold",
      }}
      text2Style={{
        textAlign: "center",
      }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
};

export default toastConfig;