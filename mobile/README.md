# Pharma Jobs Sales — Mobile App (Expo)

Production-ready **React Native (Expo + Expo Router + TypeScript)** app for
[pharmajobssales.in](https://pharmajobssales.in), connecting to the **existing**
Supabase project (Auth + PostgreSQL) — no schema changes, no new tables.

## Screens

| Tab / Route | Purpose |
| --- | --- |
| `(auth)/sign-in` | Email/password **Sign In** & **Create Account**, forgot password, session persisted across restarts via AsyncStorage |
| `(tabs)/index` | **Job feed** — search (company / role / city-HQ / division), filter chips (State / HQ / Experience), FlatList + pull-to-refresh, skeletons & empty states |
| `job/[id]` | **Job details** — description, eligibility, territory, **WhatsApp Apply** (`Linking`), **Call HR**, bookmark toggle |
| `(tabs)/saved` | **Saved jobs** — bookmarks stored locally in AsyncStorage |
| `(tabs)/profile` | Email, member since, **app version**, **Share App**, **Privacy Policy** link, **Sign Out** (with confirmation) |

## Critical rules (implemented)

- `@supabase/supabase-js` + `@react-native-async-storage/async-storage` for
  persistent mobile auth sessions.
- `detectSessionInUrl: false` in `createClient()` auth config.
- Credentials read from `process.env.EXPO_PUBLIC_SUPABASE_URL` and
  `process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY` (public-tier key only — never a
  secret/service-role key).
- Native React Native components only (`View`, `Text`, `FlatList`,
  `TouchableOpacity`, `TextInput`, `ScrollView`, `Modal`, `Linking`, …) — no
  HTML/DOM.
- **No database schema changes.** Jobs are read through the existing
  `list_app_sync_records` RPC (`collection_key = 'jobs'` → `app_sync_records`),
  signed-in members only. Auth via Supabase Auth only.

## Setup

```bash
cd mobile
npm install
cp .env.example .env    # then fill EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY
npx expo start          # scan the QR with Expo Go, or press a (Android)
```

## Type-check & bundle

```bash
npx tsc --noEmit                       # TypeScript (strict)
npx expo export --platform android     # production Metro/Hermes bundle smoke test
```

## Build (Play Store AAB)

```bash
npx eas build -p android --profile production   # requires `eas login` once
# or local: npx expo prebuild && cd android && ./gradlew bundleRelease
```

> **Package:** `in.pharmajobssales.app` — the Play package is permanent. Sign
> the native build with the **same keystore** as the existing listing
> (GitHub Actions keystore relay run `50867168041`).

## Design tokens

Deep blue **#0A4D8C** primary, emerald **#10B981** WhatsApp CTA, white cards on
**#F4F6F9** — see `src/lib/theme.ts`. SafeAreaView insets handle Android
edge-to-edge; loading skeletons, spinners and empty states are built in.

## Notes

- HR contacts (WhatsApp / Call) appear when the vacancy payload carries a
  phone number. The ad-based unlock economy from the web app can be layered on
  later without schema changes.
- App version shown in Profile comes from `app.json` (`expoConfig.version`).
- `.env` is gitignored; only the public-tier publishable key belongs there.
