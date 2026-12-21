# --- General Android / Expo Rules ---
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-dontwarn com.facebook.react.**
-keep,allowoptimization class com.facebook.react.** { *; }

# --- React Native Reanimated (Crucial for JSI) ---
# Reanimated uses NDK/JNI to bridge JS and C++. Obfuscating these breaks the bridge.
-keep,allowoptimization class com.swmansion.reanimated.** { *; }
-keep,allowoptimization class com.facebook.react.turbomodule.core.** { *; }

# --- React Native Skia ---
# Skia also relies heavily on JNI bindings.
-keep,allowoptimization class com.shopify.reactnative.skia.** { *; }

# --- Networking / OkHttp ---
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**

# --- React Query / TanStack ---
# React Query is JS-only, but we keep the native timers and network listeners stable.
-keep,allowoptimization class com.facebook.react.modules.network.** { *; }

# --- Expo Secure Store ---
# Required to ensure the encryption/decryption methods are not stripped.
-keep,allowoptimization class expo.modules.securestore.** { *; }

# --- React Native SVG ---
-keepclasseswithmembernames class com.horcrux.svg.** { native <methods>; }

# --- React Native View Shot ---
-keep,allowoptimization class fr.greweb.reactnativeviewshot.** { *; }

# --- Optimization ---
# Strip debugging information from the native code
-dontwarn android.util.Log
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
    public static *** i(...);
}

# --- Hermes (JS engine; bytecode is already obfuscated, native bridge kept) ---
-keep,allowoptimization class com.facebook.hermes.** { *; }
-dontwarn com.facebook.hermes.**

# --- JNI native methods (any library) ---
-keepclasseswithmembernames class * {
    native <methods>;
}

# --- Expo modules (notifications, location, audio/video, image, sharing,
#     document picker, file system, screen capture, clipboard, etc.) ---
# Expo modules are registered reflectively through generated code; keeping
# the expo.modules namespace prevents R8 from stripping/renaming them.
# App code (com.calmspace.**) is NOT kept and stays obfuscated.
-keep,allowoptimization class expo.modules.** { *; }
-dontwarn expo.modules.**

# --- Firebase Cloud Messaging (transitive via expo-notifications) ---
# No broad keep: the FCM service is declared in the library manifest
# (R8 keeps manifest components) and the Firebase AAR ships its own
# consumer rules, so unused Firebase code can shrink/obfuscate.
-dontwarn com.google.firebase.**

# --- React Native community / native libraries in dependencies ---
-keepclasseswithmembernames class com.reactnativecommunity.asyncstorage.** { native <methods>; }
-keepclasseswithmembernames class com.reactnativecommunity.slider.** { native <methods>; }
-keep,allowoptimization class com.swmansion.gesturehandler.** { *; }
-keep,allowoptimization class com.swmansion.rnscreens.** { *; }
-keep,allowoptimization class com.swmansion.worklets.** { *; }
-keep,allowoptimization class com.th3rdwave.safeareacontext.** { *; }
-keep,allowoptimization class com.gantix.JailMonkey.** { *; }
-dontwarn com.swmansion.**
-dontwarn com.reactnativecommunity.**

# --- Networking / Kotlin ---
-dontwarn okhttp3.**
-dontwarn retrofit2.**
-dontwarn kotlinx.coroutines.**

# --- R8 optimization aur behtar (19 Dec 2026) ---
# Access modification allow karne se R8 zyada inlining kar pata hai.
-allowaccessmodification
# Source file / line number strip: mapping file AAB mein rehti hai,
# isliye crash deobfuscation phir bhi hota hai.
-renamesourcefileattribute SourceFile
-keepattributes SourceFile,LineNumberTable

# --- Crash hardening (21 Dec 2026) ---
# NetInfo / AsyncStorage / Slider / SVG ke native hisse R8 mein
# strip/rename ho jayein to release build khulte hi crash hota
# hai, jabki debug build bilkul theek chalta hai.
-keep,allowoptimization class com.reactnativecommunity.netinfo.** { *; }
-keep,allowoptimization class com.reactnativecommunity.asyncstorage.** { *; }
-keep,allowoptimization class com.reactnativecommunity.slider.** { *; }
-keep,allowoptimization class com.horcrux.svg.** { *; }
-dontwarn com.reactnativecommunity.netinfo.**
