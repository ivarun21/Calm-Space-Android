# 🌿 Calm Space App

Welcome to **Calm Space**, a modern mental wellness platform designed to provide a supportive environment for students, peer listeners, and mental health experts. Built with **React Native**, **Expo (SDK 55)**, and **Supabase**, Calm Space offers role-specific tools to manage mental well-being effectively.

---

## ✨ Key Features

- 🧘 **Personalized Experience**: Tailored dashboards for Students, Peer Listeners, and Experts.
- 💬 **AI-Powered Chatbot**: Get instant support and resources from our integrated mental health assistant.
- 📊 **Mood Tracking**: Visualize your emotional journey with interactive charts and insights.
- 📅 **Session Management**: Easily book and manage appointments with mental health professionals.
- 🔒 **Security controls under verification**: Supabase Auth, SecureStore session persistence, server-side Edge Functions and optional device-security checks. Live database RLS, storage policies, account deletion and role authorization must be tested before production release.
- 📂 **Resource Library**: Access a curated collection of wellness articles, audios, and videos.

---

## 🛠️ Tech Stack

- **Frontend**: React Native, Expo (SDK 55), TypeScript, Expo Router
- **State Management**: React Context, TanStack Query (React Query)
- **Styling**: Native CSS, React Native Paper
- **Backend / Auth**: Supabase (Auth, PostgreSQL, Storage, Edge Functions)
- **Visuals**: React Native Skia, SVG, Chart Kit
- **Hardware Protection**: JailMonkey (Security hardening for production)

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (LTS)
- [npm](https://www.npmjs.com/)
- Android Studio/emulator or a physical Android device with an Expo development build (`expo-dev-client`); Expo Go does not support all required native modules.

### Installation

1. **Clone the repository**:
   ```bash
   git clone --branch refactor/project-structure https://github.com/ivarun21/Calm-Space-Android.git
   cd Calm-Space-Android
   ```

2. **Install dependencies**:
   ```bash
   npm ci
   ```

3. **Configure Environment Variables**:
   Copy `.env.example` to a local `.env` file and fill in your environment's public Supabase URL and anon/publishable key. Never put a service-role or secret key in `EXPO_PUBLIC_*` variables:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=YOUR_SUPABASE_URL
   EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   ```

---

## 🔐 Database & Security Setup (CRITICAL)

**Do not run a schema export or the SQL files against production as an initial setup script.** This repository contains legacy migrations but does not have a verified reproducible clean-install baseline or evidence of live RLS policies. First compare the actual Supabase database, migrations, table permissions, storage policies and function versions in a staging project, take a restorable backup, then deploy reviewed changes.

The app uses these Edge Functions: `book-session`, `send-push`, and `delete-user-auth`. Deploy each to the correct Supabase project only after validating its database dependencies, authorization and environment secrets. Service-role keys belong only in the server environment, never in Expo source or `.env` variables exposed with `EXPO_PUBLIC_`.

---

## 🏃 Running the App

### Mobile App (Expo)
To start the Expo development server:
```bash
npx expo start --dev-client
```

### Production Build
To generate a production-ready Android App Bundle (.aab):
```bash
npm run build:android
```

---

## 📂 Project Structure

- `/app`: Root of the Expo Router, contains all screens and navigation logic.
- `/supabase`: Contains database migrations and Edge Functions.
- `/api`: Centralized API hooks and services (React Query).
- `/components`: Reusable UI components.
- `/hooks`: Custom React hooks for global logic.
- `/lib`: Utility libraries (Supabase client, logging, storage service).
- `/assets`: Images, fonts, and other static resources.
- `/providers`: Context providers for global state (Auth, Query).

---

## 🧪 Testing

The app includes unit and security tests. To run them:
```bash
npm test -- --runInBand
```

---

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

*“Providing a safe space for your mental journey.”*
