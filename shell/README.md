# Pharma Jobs Sales — Android app shell (AdMob v1.1)

Pure Android app that loads `https://pharmajobssales.in` in a WebView with the
Google Mobile Ads SDK attached. Replaces the TWA package on Google Play
(same applicationId `in.pharmajobssales.app`, same keystore), so:

- No more "Running in Chrome" bar — it is a regular native app.
- AdMob banner/interstitial ads become possible (`MobileAds.registerWebView`).
- Web deploys still update the product instantly (content loads from the site).

## Build

Cloud only (repo has no local Java/Android SDK): the
`.github/workflows/build-shell-aab.yml` workflow builds `shell-release-bundle`.

## AdMob IDs

`app/build.gradle` ships a **format-valid placeholder** App ID
(`ca-app-pub-1111111111111111~2222222222`). Before any store release replace
it with the production IDs for the fresh AdMob app created for package
`in.pharmajobssales.app` — **never reuse another app's AdMob IDs**:

1. `ADMOB_APP_ID` env (workflow) or the `manifestPlaceholders` default → AdMob **App ID** (`ca-app-pub-…~…`).
2. Web ad slots (next step) → **Banner unit ID** + **Interstitial unit ID**.

## Play Console (flip when v1.1 ships)

- Ads declaration: **Yes**
- Advertising ID: **Yes** (GMA collects the AAID) + Data safety row update

## Update gate (changes reach users only via Play updates)

The app is content-pinned so a web deploy never silently changes what installed
users see:

1. Every web build writes `dist/version.json` (`scripts/write-version.mjs`,
   version = deploy commit SHA; Netlify serves it `no-cache`).
2. `build-shell-aab.yml` fetches the live `version.json` before Gradle and
   bakes it into the APK as `BuildConfig.APP_WEB_VERSION` (`WEB_VERSION` env).
3. On every cold start `MainActivity` fetches `version.json` (5 s timeout,
   fail-open when offline) and compares:
   - **match** → loads `https://pharmajobssales.in`
   - **mismatch** → loads the bundled `assets/update.html` — a branded
     "Update available" screen with an **Update on Play Store** button
     (`https://play.google.com/store/apps/details?id=in.pharmajobssales.app`)

Google OAuth returns are captured via an Android App Links intent-filter
(`autoVerify`, host `pharmajobssales.in`) so the login session always lands
inside the app's WebView instead of the external browser. The fingerprints in
`/.well-known/assetlinks.json` already cover this package.
