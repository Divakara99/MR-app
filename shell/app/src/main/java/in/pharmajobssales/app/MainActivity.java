package in.pharmajobssales.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.google.android.gms.ads.MobileAds;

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
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        MobileAds.initialize(this);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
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

        // Enables AdMob ads requested by the page (adsbygoogle tags) to be
        // served inside this WebView. Requires play-services-ads >= 20.6.0.
        MobileAds.registerWebView(webView);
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
                    webView.loadUrl("file:///android_asset/update.html");
                } else {
                    webView.loadUrl(HOME_ORIGIN + "/");
                }
            });
        }, "version-gate").start();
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
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
