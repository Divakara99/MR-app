# Pharma Jobs Sales — Android app shell (AdMob v1.1)

Pure Android app that loads `https://pharmajobssales.in` in a WebView with the
Google Mobile Ads SDK attached. Replaces the TWA package on Google Play
(same applicationId `in.pharmajobssales.app`, same keystore), so:

- No more "Running in Chrome" bar — it is a regular native app.
- Native AdMob ads (adaptive banner at the bottom + one interstitial per
  app session) — the website itself carries **no ad code** (no AdSense), so
  browsers visiting pharmajobssales.in stay ad-free.
- Web deploys still update the product instantly (content loads from the site).

## Build

Cloud only (repo has no local Java/Android SDK): the
`.github/workflows/build-shell-aab.yml` workflow builds `shell-release-bundle`.

## AdMob IDs (pure AdMob — no AdSense)

Ads are rendered **natively by the app**: an adaptive banner pinned to the
bottom of every screen, **one interstitial per app session** (armed ~1.5 s
after the first site page loads; never on the update screen), and a **real
rewarded ad in the unlock flow** (app only — the website keeps its built-in
15 s video). The web page carries **no ad code at all**, so browsers
visiting pharmajobssales.in stay ad-free.

`app/build.gradle` carries the **production IDs** of the fresh AdMob app
created for package `in.pharmajobssales.app` (**never reuse another app's
AdMob IDs**), and `public/app-ads.txt` publishes the Google publisher line
for the domain. Where each ID lives (for rotation):

1. **App ID** (`ca-app-pub-…~…`) → `manifestPlaceholders.admobAppId`
   (meta-data `com.google.android.gms.ads.APPLICATION_ID`).
2. **Banner unit** (created as `shell-banner`) → `ADMOB_BANNER_UNIT_ID`
   BuildConfig field.
3. **Interstitial unit** (created as `shell-interstitial`) →
   `ADMOB_INTERSTITIAL_UNIT_ID` BuildConfig field.
4. **Rewarded unit** (created as `shell-rewarded`) → `ADMOB_REWARDED_UNIT_ID`
   BuildConfig field — shown full-screen by `MainActivity`'s `PharmaJobsAds`
   JS bridge when the page asks to unlock a contact.

`ADMOB_APP_ID` / `ADMOB_BANNER_UNIT_ID` / `ADMOB_INTERSTITIAL_UNIT_ID` env
vars override the defaults when set — no GitHub secret needed (the IDs ship
inside every APK anyway, they are not secrets).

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
