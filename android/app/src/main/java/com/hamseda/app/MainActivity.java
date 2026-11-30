package com.refigho.app;

import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.util.Log;
import android.view.ViewGroup;
import android.widget.Toast;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "RefighoMainActivity";
    private static volatile boolean foregroundActive = false;
    private boolean rendererRecoveryScheduled = false;

    public static boolean isInForeground() {
        return foregroundActive;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        rendererRecoveryScheduled = false;
        registerPlugin(RoozhayeNativePlugin.class);
        registerPlugin(NativeAuthDiagnosticsPlugin.class);
        registerPlugin(RefighoPushPlugin.class);
        registerPlugin(RefighoUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7103);
        }
        installSafeExternalUrlInterceptor();
        // WorkManager enforces a 15-minute minimum for periodic work.
        // This is the fastest battery-conscious periodic polling Android permits here.
        PeriodicWorkRequest updateCheck = new PeriodicWorkRequest.Builder(
                GithubUpdateWorker.class, 15, TimeUnit.MINUTES).build();
        WorkManager.getInstance(getApplicationContext()).enqueueUniquePeriodicWork(
                "hamseda-github-update-check", ExistingPeriodicWorkPolicy.REPLACE, updateCheck);
        scheduleImmediateUpdateCheck();
    }

    private void scheduleImmediateUpdateCheck() {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(GithubUpdateWorker.class).build();
        WorkManager.getInstance(getApplicationContext()).enqueueUniqueWork(
                "refigho-foreground-update-check", ExistingWorkPolicy.KEEP, request);
    }

    private void installSafeExternalUrlInterceptor() {
        try {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return;
            if (getBridge() == null || getBridge().getWebView() == null) return;
            final WebView webView = getBridge().getWebView();
            // Voice-triggered playback starts after an asynchronous station lookup.
            // Allow HTML media playback in the Android WebView without a second tap.
            try {
                webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            } catch (Exception mediaSettingsError) {
                Log.w(TAG, "Could not relax WebView media playback gesture requirement", mediaSettingsError);
            }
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
                    boolean didCrash = detail != null && detail.didCrash();
                    Log.e(TAG, "WebView renderer terminated; didCrash=" + didCrash
                            + ", priorityAtExit=" + (detail == null ? -1 : detail.rendererPriorityAtExit()));
                    if (!rendererRecoveryScheduled) {
                        rendererRecoveryScheduled = true;
                        runOnUiThread(() -> {
                            try {
                                if (view != null && view.getParent() instanceof ViewGroup) {
                                    ((ViewGroup) view.getParent()).removeView(view);
                                }
                                if (view != null) view.destroy();
                            } catch (Exception cleanupError) {
                                Log.w(TAG, "Could not fully dispose terminated WebView", cleanupError);
                            }
                            if (!isFinishing() && !isDestroyed()) {
                                Log.w(TAG, "Recreating activity after WebView renderer termination");
                                recreate();
                            }
                        });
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
        announceInstalledApkUpdateIfConfirmed();
        // Recheck whenever the user returns to Refigho instead of waiting for the periodic window.
        scheduleImmediateUpdateCheck();
    }

    private void announceInstalledApkUpdateIfConfirmed() {
        try {
            android.content.SharedPreferences state = getSharedPreferences("refigho_apk_update_state", MODE_PRIVATE);
            String pendingTag = state.getString("pending_install_tag", "");
            if (pendingTag == null || !pendingTag.startsWith("dev-v")) return;
            String targetVersion = pendingTag.substring("dev-v".length());
            String installedVersion = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            if (targetVersion.equals(installedVersion)) {
                state.edit()
                    .remove("pending_install_tag")
                    .remove("prepared_tag")
                    .remove("prepared_apk")
                    .apply();
                androidx.core.app.NotificationManagerCompat.from(this).cancel(8042);
                Toast.makeText(this, "رفیقو با موفقیت به نسخه " + targetVersion + " به‌روزرسانی شد.", Toast.LENGTH_LONG).show();
            }
        } catch (Exception error) {
            Log.w(TAG, "Could not verify installed Refigho update", error);
        }
    }

    @Override
    public void onPause() {
        foregroundActive = false;
        super.onPause();
    }
}
