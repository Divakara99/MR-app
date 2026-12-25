package in.pharmajobssales.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Pharma Jobs Sales v1.1 — native Android shell (pure Play Store app).
 *
 * Loads https://pharmajobssales.in inside a WebView so the app is a pure
 * Android application (no "Running in Chrome" TWA bar). Content is pinned:
 * the update gate only loads the site while it matches the web build this
 * APK was pinned to — any web change makes the app show "Update available"
 * (Play Store) instead of silently serving the new content to old versions.
 * Google OAuth returns are captured through Android App Links so the session
 * always lands inside the app, never in the external browser.
 */
public class MainActivity extends Activity {

    private static final String HOME_ORIGIN = "https://pharmajobssales.in";
    private static final String HOME_HOST = "pharmajobssales.in";
    private static final String VERSION_URL = HOME_ORIGIN + "/version.json";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private AdView bannerView;
    private ValueCallback<Uri[]> filePathCallback;
    private InterstitialAd interstitialAd;
    private boolean siteFirstPageLoaded = false;
    private boolean interstitialRequested = false;
    private boolean interstitialShown = false;
    private RewardedAd rewardedAd;
    private boolean rewardedLoading = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        MobileAds.initialize(this);

        // Layout: the site on top, a native AdMob banner pinned to the
        // bottom (shrink-to-fit — nothing is ever covered by the ad).
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        root.addView(webView);

        DisplayMetrics display = getResources().getDisplayMetrics();
        int bannerWidthDp = Math.max(320, Math.round(display.widthPixels / display.density));
        bannerView = new AdView(this);
        bannerView.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(this, bannerWidthDp));
        bannerView.setAdUnitId(BuildConfig.ADMOB_BANNER_UNIT_ID);
        root.addView(bannerView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        setContentView(root);

        // targetSdk 36 = edge-to-edge enforced on Android 15+: without this,
        // the site draws behind the status (network) bar at the top and the
        // gesture/menu bar at the bottom. Pad the whole root (WebView +
        // banner) with the system-bar insets so both bars stay clear — but
        // only when the content really starts at the very top (edge-to-edge).
        // On devices whose decor already fits the bars the root starts below
        // the status bar, so padding is skipped and no white gap appears.
        root.post(new Runnable() {
            @Override
            public void run() {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    int[] loc = new int[2];
                    root.getLocationOnScreen(loc);
                    if (loc[1] > 0) return; // decor already fits the status bar
                    root.setOnApplyWindowInsetsListener((v, insets) -> {
                        Insets bars = insets.getInsetsIgnoringVisibility(
                                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                        v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                        return insets;
                    });
                    root.requestApplyInsets();
                }
            }
        });

        // The site header is light and the padded bar strips are white — force
        // DARK status ("network") bar and navigation ("menu") bar icons so both
        // stay readable instead of white-on-white (framework Material.Light
        // leaves the icons white by default).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().getInsetsController().setSystemBarsAppearance(
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        } else {
            int ui = getWindow().getDecorView().getSystemUiVisibility()
                    | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ui |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            getWindow().getDecorView().setSystemUiVisibility(ui);
        }

        bannerView.loadAd(new AdRequest.Builder().build());
        loadInterstitial();
        loadRewarded();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // Always fetch the site fresh — the update gate already requires an
        // online, version-matched build, so the HTTP cache only ever risks
        // showing a stale page after an APK update.
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " PharmaJobsSalesApp/1.1");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                boolean sameSite = ("http".equals(scheme) || "https".equals(scheme))
                        && (host.equals(HOME_HOST) || host.endsWith("." + HOME_HOST));
                if (sameSite) {
                    return false; // Stay inside the app.
                }
                // Everything else (WhatsApp, Gmail/mailto, tel:, Play, support
                // links) hands off to the matching Android app via intent.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // No installed app handles this scheme — ignore.
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!siteFirstPageLoaded && url != null && url.startsWith(HOME_ORIGIN)) {
                    // The gate passed and the site is up — arm one
                    // interstitial per app session, shortly after the page
                    // is usable. The update screen (file://) never arms it.
                    siteFirstPageLoaded = true;
                    view.postDelayed(() -> {
                        interstitialRequested = true;
                        showInterstitialIfReady();
                    }, 1500);
                    // After an APK update the previous install's
                    // service-worker build can still be on screen (the SPA
                    // never full-reloads itself) — clear it once per pin.
                    scheduleFreshStart(view);
                }
            }
        });

        // Profile photo / resume uploads: bridge the native file picker so the
        // web page's <input type="file"> keeps working inside the shell.
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                String[] acceptTypes = params != null ? params.getAcceptTypes() : null;
                if (acceptTypes != null && acceptTypes.length > 0
                        && acceptTypes[0] != null && !acceptTypes[0].isEmpty()) {
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes);
                }
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });

        Uri launchData = getIntent() != null ? getIntent().getData() : null;
        if (launchData != null && HOME_HOST.equals(launchData.getHost())) {
            // Launched by an App Link — the Google OAuth return (or a shared
            // pharmajobssales.in link). Load it straight into the app's
            // WebView so the session lands inside the app, never in the
            // external browser.
            webView.loadUrl(launchData.toString());
        } else if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            startVersionGate();
        }

        // Keeps the GMA SDK aware of this WebView. The ads themselves are
        // served natively (bottom banner, one interstitial per session, and
        // rewarded ads for the unlock flow); the page carries no ad code, so
        // browsers stay ad-free.
        MobileAds.registerWebView(webView);

        // Unlock-flow bridge: the page asks for a real rewarded ad and gets
        // window.__onNativeRewarded (earned) / __onNativeRewardedFail back.
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void showRewarded() {
                runOnUiThread(() -> showNativeRewarded());
            }

            /** Installed-app version for the menu footer: "v1.1.0 (1006)". */
            @JavascriptInterface
            public String getAppVersion() {
                return "v" + BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")";
            }

            /** Update gate's "Check again" — re-runs the pin compare. On a
             *  match the site loads exactly like a passing cold start. */
            @JavascriptInterface
            public void checkUpdate() {
                new Thread(() -> {
                    final String live = fetchLiveVersion();
                    runOnUiThread(() -> {
                        if (webView == null || isFinishing()) return;
                        if (live != null && !live.isEmpty() && live.equals(BuildConfig.APP_WEB_VERSION)) {
                            if (bannerView != null) bannerView.setVisibility(View.VISIBLE);
                            webView.loadUrl(HOME_ORIGIN + "/");
                        } else if (webView != null) {
                            webView.evaluateJavascript("window.__gateResult&&window.__gateResult(false)", null);
                        }
                    });
                }, "version-gate-check").start();
            }
        }, "PharmaJobsAds");
    }

    /**
     * Update gate — the core of "changes only reach users via a Play Store
     * update". The app loads the site only while pharmajobssales.in is still
     * on the exact web build this APK was pinned to at build time. When the
     * site ships a newer build, old app versions show the bundled
     * "Update available" screen with a Play Store button instead of the new
     * content. If the version check itself fails (offline), the site is
     * loaded anyway — an offline device cannot display it either way.
     */
    private void startVersionGate() {
        new Thread(() -> {
            final String live = fetchLiveVersion();
            runOnUiThread(() -> {
                if (isFinishing() || webView == null) return;
                if (live != null && !live.isEmpty() && !live.equals(BuildConfig.APP_WEB_VERSION)) {
                    // Update screen — no site, so no ad either.
                    if (bannerView != null) bannerView.setVisibility(View.GONE);
                    webView.loadUrl("file:///android_asset/update.html");
                } else {
                    webView.loadUrl(HOME_ORIGIN + "/");
                }
            });
        }, "version-gate").start();
    }

    /**
     * One-time freshness pass after an APK update: the previous install's
     * service worker + cache can keep serving the OLD site build even
     * though the gate passed for the new pin. When the stored pin differs
     * from this build's pin, unregister every service worker, delete every
     * cache and reload once — the reload then lands on the fresh, network
     * build (LOAD_NO_CACHE) and re-registers the new service worker.
     */
    private void scheduleFreshStart(final WebView view) {
        SharedPreferences prefs = getSharedPreferences("shell", MODE_PRIVATE);
        if (BuildConfig.APP_WEB_VERSION.equals(prefs.getString("web_pin", ""))) {
            return; // Same pin as last launch — nothing stale can be showing.
        }
        prefs.edit().putString("web_pin", BuildConfig.APP_WEB_VERSION).apply();
        final String fresh = "(function(){"
                + "var u=navigator.serviceWorker?"
                + "navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})})"
                + ":Promise.resolve();"
                + "var c=(typeof caches!=='undefined')?"
                + "caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k)}))})"
                + ":Promise.resolve();"
                + "Promise.all([u,c]).then(function(){location.reload()}).catch(function(){location.reload()})"
                + "})()";
        view.postDelayed(() -> {
            if (!isFinishing() && webView == view) view.evaluateJavascript(fresh, null);
        }, 600);
    }

    private String fetchLiveVersion() {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(VERSION_URL + "?t=" + System.currentTimeMillis());
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "PharmaJobsSalesApp/1.1");
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
                return new JSONObject(body.toString()).optString("version", "");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /**
     * Interstitial — one per app session, armed ~1.5 s after the first
     * site page finishes loading (never on the update screen). Loaded at
     * startup so the ad is ready by the time the delay elapses.
     */
    private void loadInterstitial() {
        InterstitialAd.load(this, BuildConfig.ADMOB_INTERSTITIAL_UNIT_ID,
                new AdRequest.Builder().build(),
                new InterstitialAdLoadCallback() {
                    @Override
                    public void onAdLoaded(InterstitialAd ad) {
                        interstitialAd = ad;
                        showInterstitialIfReady();
                    }

                    @Override
                    public void onAdFailedToLoad(LoadAdError error) {
                        interstitialAd = null;
                    }
                });
    }

    private void showInterstitialIfReady() {
        if (!interstitialRequested || interstitialShown || interstitialAd == null) return;
        if (isFinishing() || !hasWindowFocus()) return;
        interstitialShown = true;
        InterstitialAd ad = interstitialAd;
        interstitialAd = null;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                // One interstitial per session — nothing to reload.
            }

            @Override
            public void onAdFailedToShowFullScreenContent(AdError error) {
                // Nothing shows this session; the next cold start reloads.
            }
        });
        ad.show(this);
    }

    /**
     * Real AdMob rewarded ad for the unlock flow. The page calls this via
     * the PharmaJobsAds JS bridge; the result returns through
     * window.__onNativeRewarded (reward earned — grant the reveal) or
     * __onNativeRewardedFail (no ad ready — the web app falls back to its
     * built-in 15s video). Preloaded at startup and after every show.
     */
    private void loadRewarded() {
        if (rewardedAd != null || rewardedLoading || isFinishing()) return;
        rewardedLoading = true;
        RewardedAd.load(this, BuildConfig.ADMOB_REWARDED_UNIT_ID, new AdRequest.Builder().build(),
                new RewardedAdLoadCallback() {
                    @Override
                    public void onAdLoaded(RewardedAd ad) {
                        rewardedAd = ad;
                        rewardedLoading = false;
                    }

                    @Override
                    public void onAdFailedToLoad(LoadAdError error) {
                        rewardedLoading = false;
                    }
                });
    }

    private void showNativeRewarded() {
        if (isFinishing() || webView == null) return;
        if (rewardedAd == null) {
            notifyRewardedJs(false);
            loadRewarded();
            return;
        }
        final RewardedAd ad = rewardedAd;
        rewardedAd = null;
        final boolean[] earned = {false};
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                if (!earned[0]) notifyRewardedJs(false); // closed early — no reward
                loadRewarded();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(AdError error) {
                notifyRewardedJs(false);
                loadRewarded();
            }
        });
        try {
            ad.show(this, rewardItem -> {
                earned[0] = true;
                notifyRewardedJs(true);
            });
        } catch (Exception e) {
            notifyRewardedJs(false);
            loadRewarded();
        }
    }

    private void notifyRewardedJs(boolean success) {
        runOnUiThread(() -> {
            if (webView == null) return;
            webView.evaluateJavascript(success
                    ? "(window.__onNativeRewarded&&window.__onNativeRewarded())"
                    : "(window.__onNativeRewardedFail&&window.__onNativeRewardedFail())", null);
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri data = intent.getData();
        if (data != null && HOME_HOST.equals(data.getHost()) && webView != null) {
            // App Link return while the app is already running — the Google
            // OAuth callback. Keep the session inside the app's WebView.
            webView.loadUrl(data.toString());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onPause() {
        if (bannerView != null) bannerView.pause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (bannerView != null) bannerView.resume();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (bannerView != null) {
            bannerView.destroy();
            bannerView = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
