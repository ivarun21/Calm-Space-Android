# Calm Space — Developer Setup Guide

## Project Overview
Calm Space is an Android mental wellness application built with React Native, Expo Router, TypeScript, and Supabase.

## Requirements
- Node.js (supported LTS version compatible with the project)
- npm
- Git
- Android Studio
- Android SDK
- Java Development Kit (JDK)

## Getting Started

1. Clone the repository:
   ```bash
   git clone https://github.com/ivarun21/Calm-Space-Android.git
   ```

2. Open the project:
   ```bash
   cd Calm-Space-Android
   ```

3. Install dependencies:
   ```bash
   npm ci
   ```

4. Configure environment variables using the project's `.env.example` file once it has been created. Do not commit actual secrets.

5. Generate native Android files if the `android` directory is absent:
   ```bash
   npx expo prebuild --platform android
   ```

6. Open the generated `android` directory in Android Studio.

## Project Structure

- `app/` — Navigation and application screens
- `components/` — Reusable UI components
- `providers/` — Shared application context
- `hooks/` — Custom React hooks
- `lib/` — Shared utilities and integrations
- `supabase/` — Backend functions and database migrations
- `assets/` — Fonts, images, and other assets
- `docs/` — Developer documentation

## Development Checks

```bash
npx tsc --noEmit
npm run lint
```

## Security Guidelines

- Never commit private keys, passwords, or real `.env` files.
- Keep Supabase Row Level Security enabled and properly configured.
- Verify server-side authorization for sensitive operations.
- Never commit Android release signing credentials.
- Test security and privacy-sensitive functionality before production release.

## Android Release

The final Android App Bundle (`.aab`) must be generated using a secure release signing configuration. Release signing, testing, and Play Store submission instructions will be documented separately.

## Project Maintainer

Varun Kumar
