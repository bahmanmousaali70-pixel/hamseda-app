package com.refigho.app;

import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static volatile boolean foregroundActive = false;

    public static boolean isInForeground() {
        return foregroundActive;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RoozhayeNativePlugin.class);
        registerPlugin(NativeAuthDiagnosticsPlugin.class);
        registerPlugin(NativeGoogleAuthPlugin.class);
        registerPlugin(RefighoPushPlugin.class);
        if (!"myket".equals(BuildConfig.DISTRIBUTION)) {
            // Direct builds only: store builds must not expose self-update.
            registerPlugin(RefighoUpdaterPlugin.class);
        }
        registerPlugin(MyketIapPlugin.class);
        super.onCreate(savedInstanceState);
        // Notification permission is requested contextually from the UI
        // (onboarding/settings) after explaining why, never on first launch.
        installSafeExternalUrlInterceptor();
        dispatchWidgetAction(getIntent());
        // Update scheduling must never crash app launch: a WorkManager/R8
        // failure here previously took the whole process down on open.
        try {
            if ("myket".equals(BuildConfig.DISTRIBUTION)) {
                // Store builds update through Myket only; also clear any worker
                // scheduled by an earlier direct build on this device.
                WorkManager.getInstance(getApplicationContext()).cancelUniqueWork("hamseda-github-update-check");
            } else {
                // Periodic only. The old one-time request on every launch made
                // the worker auto-download a full APK in the background while
                // the user was changing settings or downloading a delta by
                // hand, competing for bandwidth/memory and crashing the app.
                PeriodicWorkRequest updateCheck = new PeriodicWorkRequest.Builder(GithubUpdateWorker.class, 12, TimeUnit.HOURS).build();
                WorkManager.getInstance(getApplicationContext()).enqueueUniquePeriodicWork(
                        "hamseda-github-update-check", ExistingPeriodicWorkPolicy.KEEP, updateCheck);
            }
        } catch (Throwable ignored) {
            // The manual update center still works without the background check.
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchWidgetAction(intent);
    }

    private void dispatchWidgetAction(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("refigho_widget_action");
        if (action == null || action.trim().isEmpty()) return;
        intent.removeExtra("refigho_widget_action");
        final String safeAction = action.replaceAll("[^a-z]", "");
        if (safeAction.isEmpty()) return;
        new android.os.Handler(getMainLooper()).postDelayed(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript("window.__refighoWidgetAction=\"" + safeAction + "\";window.dispatchEvent(new CustomEvent(\"refigho-widget-action\",{detail:{action:\"" + safeAction + "\"}}));", null);
                }
            } catch (Exception ignored) {}
        }, 900);
    }

    private void installSafeExternalUrlInterceptor() {
        try {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return;
            if (getBridge() == null || getBridge().getWebView() == null) return;
            final WebView webView = getBridge().getWebView();
            final WebViewClient delegate = webView.getWebViewClient();
            webView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    String url = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
                    if (tryHandleExternalUrl(url)) {
                        return true;
                    }
                    return delegate != null && delegate.shouldOverrideUrlLoading(view, request);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    if (tryHandleExternalUrl(url)) {
                        return true;
                    }
                    return delegate != null && delegate.shouldOverrideUrlLoading(view, url);
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    return delegate != null ? delegate.shouldInterceptRequest(view, request) : super.shouldInterceptRequest(view, request);
                }

                @Override
                public void onPageStarted(WebView view, String url, Bitmap favicon) {
                    if (delegate != null) delegate.onPageStarted(view, url, favicon);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    if (delegate != null) delegate.onPageFinished(view, url);
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (delegate != null) delegate.onReceivedError(view, request, error);
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // A WebView renderer crash (OOM/native) used to take the
                    // whole app out a few seconds after entry. Recover by
                    // recreating the activity once; a repeat crash inside
                    // 15s finishes gracefully instead of looping forever.
                    try {
                        android.content.SharedPreferences prefs =
                                getSharedPreferences("refigho_crash_guard", MODE_PRIVATE);
                        long now = System.currentTimeMillis();
                        long last = prefs.getLong("last_renderer_recovery", 0L);
                        prefs.edit().putLong("last_renderer_recovery", now).apply();
                        if (now - last < 15000L) {
                            finish();
                        } else {
                            recreate();
                        }
                    } catch (Throwable ignored) {
                        finish();
                    }
                    return true;
                }
            });
        } catch (Exception ignored) {
        }
    }

    public boolean tryHandleExternalUrl(String url) {
        if (url == null || url.trim().isEmpty()) return false;
        String lower = url.trim().toLowerCase(Locale.ROOT);
        try {
            if (lower.startsWith("intent://")) {
                Intent parsed = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                if (parsed != null) {
                    parsed.addCategory(Intent.CATEGORY_BROWSABLE);
                    parsed.setComponent(null);
                    parsed.setSelector(null);
                    parsed.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (parsed.resolveActivity(getPackageManager()) != null) {
                        startActivity(parsed);
                        return true;
                    }
                    String fallbackUrl = parsed.getStringExtra("browser_fallback_url");
                    if (fallbackUrl != null && !fallbackUrl.trim().isEmpty()) {
                        Intent fb = new Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl));
                        fb.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fb);
                        return true;
                    }
                }
                return true;
            }
            if (lower.startsWith("geo:")
                    || lower.startsWith("tel:")
                    || lower.startsWith("mailto:")
                    || lower.startsWith("smsto:")
                    || lower.startsWith("sms:")
                    || lower.contains("maps.google.com")
                    || lower.contains("google.com/maps")
                    || lower.contains("maps.app.goo.gl")
                    || lower.contains("tapnfc.ir")) {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(viewIntent);
                return true;
            }
            if (lower.startsWith("http://") || lower.startsWith("https://")) {
                Uri uri = Uri.parse(url);
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
                String bridgeHost = getBridge() != null && getBridge().getLocalUrl() != null
                        ? Uri.parse(getBridge().getLocalUrl()).getHost()
                        : "localhost";
                if (!host.isEmpty() && !host.equals(bridgeHost) && !"localhost".equals(host) && !"127.0.0.1".equals(host)) {
                    Intent extIntent = new Intent(Intent.ACTION_VIEW, uri);
                    extIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(extIntent);
                    return true;
                }
            }
        } catch (Exception ignored) {
            return lower.startsWith("intent://");
        }
        return false;
    }

    @Override
    public void onResume() {
        super.onResume();
        foregroundActive = true;
    }

    @Override
    public void onPause() {
        foregroundActive = false;
        super.onPause();
    }
}
