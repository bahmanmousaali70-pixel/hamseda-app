package com.refigho.app;

import android.content.Intent;
import android.content.SharedPreferences;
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
import java.io.File;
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
        reconcileStaleWebUpdateBeforeBridge();
        registerPlugin(RoozhayeNativePlugin.class);
        registerPlugin(NativeAuthDiagnosticsPlugin.class);
        registerPlugin(RefighoPushPlugin.class);
        registerPlugin(RefighoUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7103);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Notification permission request skipped", error);
        }
        installSafeExternalUrlInterceptor();
        try {
            // WorkManager enforces a 15-minute minimum for periodic work.
            // This is the fastest battery-conscious periodic polling Android permits here.
            PeriodicWorkRequest updateCheck = new PeriodicWorkRequest.Builder(
                    GithubUpdateWorker.class, 15, TimeUnit.MINUTES).build();
            WorkManager.getInstance(getApplicationContext()).enqueueUniquePeriodicWork(
                    "hamseda-github-update-check", ExistingPeriodicWorkPolicy.REPLACE, updateCheck);
            scheduleImmediateUpdateCheck();
        } catch (Throwable error) {
            Log.w(TAG, "Could not schedule update checks cleanly", error);
        }
    }

    private void reconcileStaleWebUpdateBeforeBridge() {
        try {
            SharedPreferences webPrefs = getSharedPreferences("CapWebViewSettings", MODE_PRIVATE);
            String serverPath = webPrefs.getString("serverBasePath", "");
            boolean hasCustomPath = serverPath != null && !serverPath.trim().isEmpty() && !"public".equals(serverPath);
            if (!hasCustomPath) return;

            SharedPreferences updatePrefs = getSharedPreferences("refigho_web_update", MODE_PRIVATE);
            String storedVersion = updatePrefs.getString("web_version", "");
            String binaryVersion = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            File pathDir = new File(serverPath);

            boolean missingDir = !pathDir.isAbsolute() || !pathDir.isDirectory() || !new File(pathDir, "index.html").isFile();
            boolean staleVersion = storedVersion == null || storedVersion.trim().isEmpty()
                    || (binaryVersion != null && compareVersionParts(storedVersion, binaryVersion) < 0);

            if (missingDir || staleVersion) {
                webPrefs.edit().remove("serverBasePath").commit();
                updatePrefs.edit().remove("web_version").commit();
                Log.i(TAG, "Cleared stale or missing OTA serverBasePath before Bridge startup");
            }
        } catch (Throwable error) {
            Log.w(TAG, "Pre-bridge web update reconciliation failed cleanly", error);
        }
    }

    private static int compareVersionParts(String left, String right) {
        String[] a = left.split("\\.");
        String[] b = right.split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int av = i < a.length ? parseVersionInt(a[i]) : 0;
            int bv = i < b.length ? parseVersionInt(b[i]) : 0;
            if (av != bv) return Integer.compare(av, bv);
        }
        return 0;
    }

    private static int parseVersionInt(String raw) {
        try {
            return Integer.parseInt(raw.replaceAll("[^0-9].*$", ""));
        } catch (Throwable ignored) {
            return 0;
        }
    }

    private void scheduleImmediateUpdateCheck() {
        try {
            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(GithubUpdateWorker.class).build();
            WorkManager.getInstance(getApplicationContext()).enqueueUniqueWork(
                    "refigho-foreground-update-check", ExistingWorkPolicy.KEEP, request);
        } catch (Throwable error) {
            Log.w(TAG, "Immediate update check scheduling failed", error);
        }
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
                        SharedPreferences healthPrefs = getSharedPreferences("refigho_runtime_health", MODE_PRIVATE);
                        long now = System.currentTimeMillis();
                        long lastRecreateAt = healthPrefs.getLong("last_renderer_recreate_ms", 0L);
                        boolean rapidLoop = lastRecreateAt > 0L && (now - lastRecreateAt) < 20000L;
                        runOnUiThread(() -> {
                            try {
                                if (view != null && view.getParent() instanceof ViewGroup) {
                                    ((ViewGroup) view.getParent()).removeView(view);
                                }
                                if (view != null) view.destroy();
                            } catch (Throwable cleanupError) {
                                Log.w(TAG, "Could not fully dispose terminated WebView", cleanupError);
                            }
                            if (rapidLoop) {
                                Log.e(TAG, "Skipping activity recreate() to prevent WebView crash loop");
                                Toast.makeText(
                                        MainActivity.this,
                                        "به دلیل محدودیت حافظه سیستم، نمایشگر متوقف شد؛ لطفاً رفیقو را یک‌بار ببندید و باز کنید.",
                                        Toast.LENGTH_LONG
                                ).show();
                                return;
                            }
                            if (!isFinishing() && !isDestroyed()) {
                                healthPrefs.edit().putLong("last_renderer_recreate_ms", now).commit();
                                Log.w(TAG, "Recreating activity once after WebView renderer termination");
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
        try {
            SharedPreferences nativePrefs = getSharedPreferences("rmz_native_prefs", MODE_PRIVATE);
            if (nativePrefs.getBoolean("keep_alive_enabled", false) && !KeepAliveForegroundService.isRunning) {
                KeepAliveForegroundService.startSafely(getApplicationContext());
            }
        } catch (Throwable ignored) {
        }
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
                    .remove("auto_prompted_tag")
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
