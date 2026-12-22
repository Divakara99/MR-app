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
