package com.refigho.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import androidx.core.content.FileProvider;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSArray;
import com.getcapacitor.plugin.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "RefighoUpdater")
public class RefighoUpdaterPlugin extends Plugin {
    private static final String PREFS = "refigho_web_update";
    private static final String WEB_PREFS = "CapWebViewSettings";
    private static final String SERVER_PATH_KEY = "serverBasePath";
    private static final long MAX_ARCHIVE_BYTES = 220L * 1024L * 1024L;
    private static final int MAX_ENTRIES = 20000;
    // Pause/resume: the partial file stays on disk, so resuming (or reopening
    // the update center after closing the page) continues with a Range
    // request instead of restarting from zero.
    private static volatile boolean pauseRequested = false;
    private static volatile HttpURLConnection activeConnection = null;
    private static volatile boolean downloadActive = false;

    private static class DownloadPausedException extends IOException {
        DownloadPausedException() { super("DOWNLOAD_PAUSED"); }
    }

    @PluginMethod
    public void pauseDownload(PluginCall call) {
        pauseRequested = true;
        HttpURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
        result.put("paused", true);
        result.put("active", downloadActive);
        call.resolve(result);
    }

    @PluginMethod
    public void getDownloadState(PluginCall call) {
        com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
        result.put("active", downloadActive);
        long patchPart = 0, fullPart = 0;
        String targetVersion = "";
        String mode = "";
        String baseVersion = "";
        try {
            File work = new File(getContext().getFilesDir(), "refigho-apk-update");
            File[] files = work.listFiles();
            if (files != null) for (File f : files) {
                if (f.getName().startsWith("patch-") && f.getName().endsWith(".part")) patchPart = Math.max(patchPart, f.length());
                if (f.getName().startsWith("full-") && f.getName().endsWith(".part")) fullPart = Math.max(fullPart, f.length());
            }
            File meta = new File(work, "download-meta.json");
            if (meta.isFile()) {
                JSONObject metaJson = new JSONObject(new String(readLimited(meta, 65536), "UTF-8"));
                targetVersion = metaJson.optString("targetVersion", "");
                mode = metaJson.optString("mode", "");
                baseVersion = metaJson.optString("baseVersion", "");
            }
        } catch (Exception ignored) {}
        result.put("patchPartBytes", patchPart);
        result.put("fullPartBytes", fullPart);
        result.put("targetVersion", targetVersion);
        result.put("mode", mode);
        result.put("baseVersion", baseVersion);
        call.resolve(result);
    }

    @PluginMethod
    public void fetchReleases(PluginCall call) {
        new Thread(() -> {
            // github.com DNS is unreliable on Iranian networks, so the TapNFC
            // proxy is the primary source and GitHub only a fallback. Asset
            // download URLs are always rewritten to the proxy.
            String stamp = String.valueOf(System.currentTimeMillis());
            String[] endpoints = new String[] {
                "https://tapnfc.ir/refigho-api/api/updates/releases?refigho_refresh=" + stamp,
                "https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app/releases?per_page=100&page=1&refigho_refresh=" + stamp
            };
            Throwable lastError = null;
            for (String endpoint : endpoints) {
                HttpURLConnection connection = null;
                try {
                    connection = (HttpURLConnection) new URL(endpoint).openConnection();
                    connection.setRequestMethod("GET");
                    connection.setConnectTimeout(12000);
                    connection.setReadTimeout(25000);
                    connection.setUseCaches(false);
                    connection.setRequestProperty("Accept", "application/vnd.github+json");
                    connection.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0");
                    connection.setRequestProperty("Pragma", "no-cache");
                    connection.setRequestProperty("User-Agent", "Refigho-Android-Updater/1.3");
                    connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                    int status = connection.getResponseCode();
                    InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    if (stream != null) {
                        try (InputStream input = stream) {
                            byte[] buffer = new byte[8192];
                            int count;
                            while ((count = input.read(buffer)) != -1) {
                                if (output.size() + count > 8 * 1024 * 1024) throw new IOException("Release metadata is too large");
                                output.write(buffer, 0, count);
                            }
                        }
                    }
                    if (status < 200 || status >= 300) throw new IOException("Update metadata HTTP " + status);
                    JSONArray releases = new JSONArray(output.toString("UTF-8"));
                    if (releases.length() == 0) throw new IOException("Release metadata is empty");
                    for (int i = 0; i < releases.length(); i++) {
                        JSONArray assets = releases.getJSONObject(i).optJSONArray("assets");
                        if (assets == null) continue;
                        for (int j = 0; j < assets.length(); j++) {
                            JSONObject asset = assets.getJSONObject(j);
                            long assetId = asset.optLong("id", 0);
                            if (assetId > 0) asset.put("browser_download_url",
                                    "https://tapnfc.ir/refigho-api/api/updates/assets/" + assetId);
                        }
                    }
                    com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
                    result.put("json", releases.toString());
                    result.put("source", endpoint.contains("tapnfc.ir") ? "tapnfc" : "github-fallback");
                    call.resolve(result);
                    return;
                } catch (Throwable error) {
                    lastError = error;
                } finally {
                    if (connection != null) connection.disconnect();
                }
            }
            call.reject("بررسی نسخه جدید از هر دو مسیر رفیقو و گیت‌هاب ناموفق بود: " +
                    (lastError == null || lastError.getMessage() == null ? "خطای شبکه" : lastError.getMessage()),
                    "RELEASE_FETCH_FAILED", asException(lastError));
        }, "RefighoReleaseCheck").start();
    }

    @PluginMethod
    public void installBundle(PluginCall call) {
        final String url = call.getString("url", "");
        final String sha = call.getString("sha256", "").toLowerCase(Locale.ROOT);
        final String version = call.getString("version", "");
        final String mode = call.getString("mode", "");
        final String baseVersion = call.getString("baseVersion", "");
        final long expectedSize = call.getLong("size", -1L);
        if (downloadActive) { call.reject("دانلود به‌روزرسانی در حال انجام است.", "DOWNLOAD_ACTIVE"); return; }
        pauseRequested = false;
        if (!isAllowedUrl(url) || !sha.matches("[a-f0-9]{64}") || !version.matches("\\d+\\.\\d+\\.\\d+") || !(mode.equals("full") || mode.equals("delta"))) {
            call.reject("اطلاعات بسته به‌روزرسانی معتبر نیست.", "INVALID_UPDATE");
            return;
        }
        new Thread(() -> {
            File work = null;
            try {
                Context context = getContext();
                File root = new File(context.getFilesDir(), "refigho-web-updates");
                if (!root.exists() && !root.mkdirs()) throw new IOException("Cannot create update directory");
                work = new File(root, ".staging-" + UUID.randomUUID());
                if (!work.mkdirs()) throw new IOException("Cannot create staging directory");
                // Keep the archive outside the staging dir so a paused or
                // interrupted download resumes instead of restarting.
                File archive = new File(root, "download-" + sha + ".zip");
                downloadAndVerify(url, archive, sha, expectedSize);
                File unpacked = new File(work, "unpacked");
                if (!unpacked.mkdirs()) throw new IOException("Cannot create extraction directory");
                unzipSafely(archive, unpacked);
                archive.delete();

                JSONObject manifest = readManifest(unpacked);
                if (!version.equals(manifest.optString("version", "")) || !mode.equals(manifest.optString("type", ""))) {
                    throw new IOException("Update manifest does not match release metadata");
                }

                File payload = new File(work, "payload");
                if (!payload.mkdirs()) throw new IOException("Cannot create payload directory");
                if ("full".equals(mode)) {
                    copyDirectoryContents(unpacked, payload, "__refigho_update_manifest.json");
                } else {
                    String installed = currentWebVersion(context);
                    if (!baseVersion.equals(installed) || !baseVersion.equals(manifest.optString("baseVersion", ""))) {
                        throw new IOException("نسخه پایه با برنامه نصب‌شده هماهنگ نیست؛ بسته کامل لازم است.");
                    }
                    String activePath = getBridge().getServerBasePath();
                    if (activePath != null && !activePath.trim().isEmpty() && new File(activePath).isDirectory()) {
                        copyDirectoryContents(new File(activePath), payload, null);
                    } else {
                        copyAssetsDirectory(context, "public", payload);
                    }
                    JSONArray deleted = manifest.optJSONArray("deleted");
                    if (deleted != null) {
                        for (int i = 0; i < deleted.length(); i++) {
                            File target = safeChild(payload, deleted.getString(i));
                            deleteRecursively(target);
                        }
                    }
                    copyDirectoryContents(unpacked, payload, "__refigho_update_manifest.json");
                }
                verifyManifestFiles(payload, manifest);
                File index = new File(payload, "index.html");
                if (!index.isFile() || index.length() == 0) throw new IOException("index.html is missing from update");

                File destination = new File(root, version);
                if (destination.exists()) deleteRecursively(destination);
                if (!payload.renameTo(destination)) {
                    copyDirectoryContents(payload, destination, null);
                    if (!destination.isDirectory()) throw new IOException("Cannot finalize update");
                }

                String path = destination.getAbsolutePath();
                getBridge().setServerBasePath(path);
                SharedPreferences webPrefs = context.getSharedPreferences(WEB_PREFS, Context.MODE_PRIVATE);
                webPrefs.edit().putString(SERVER_PATH_KEY, path).apply();
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("web_version", version).apply();

                com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
                result.put("version", version);
                result.put("mode", mode);
                result.put("path", path);
                call.resolve(result);
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().reload();
                }, 650);
            } catch (DownloadPausedException paused) {
                call.reject("دانلود متوقف شد؛ با دکمه ادامه از همان‌جا ادامه پیدا می‌کند.", "DOWNLOAD_PAUSED", paused);
            } catch (Throwable error) {
                call.reject("به‌روزرسانی اعمال نشد: " + (error.getMessage() == null ? "خطای ناشناخته" : error.getMessage()), "UPDATE_FAILED", asException(error));
            } finally {
                if (work != null) deleteRecursively(work);
            }
        }, "RefighoUpdater").start();
    }


    @PluginMethod
    public void getInstalledAppVersion(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long code = android.os.Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
            result.put("version", info.versionName == null ? "" : info.versionName);
            result.put("versionCode", code);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("خواندن نسخه نصب‌شده اندروید ممکن نشد.", "INSTALLED_VERSION_FAILED", error);
        }
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final String manifestUrl = call.getString("manifestUrl", "");
        final String patchUrl = call.getString("patchUrl", "");
        final String fullUrl = call.getString("fullUrl", "");
        final boolean allowFullDownload = Boolean.TRUE.equals(call.getBoolean("allowFullDownload", false));
        final List<String[]> deltaSteps = new ArrayList<>();
        try {
            JSArray steps = call.getArray("steps");
            if (steps != null) {
                for (int i = 0; i < steps.length(); i++) {
                    JSONObject step = steps.getJSONObject(i);
                    deltaSteps.add(new String[] {
                        step.optString("baseVersion", ""),
                        step.optString("targetVersion", ""),
                        step.optString("manifestUrl", ""),
                        step.optString("patchUrl", "")
                    });
                }
            }
        } catch (Exception invalidSteps) {
            call.reject("مسیر دلتای زنجیره‌ای معتبر نیست.", "INVALID_DELTA_CHAIN", invalidSteps);
            return;
        }
        boolean stepUrlsValid = true;
        for (String[] step : deltaSteps) {
            if (!step[0].matches("\\d+\\.\\d+\\.\\d+") || !step[1].matches("\\d+\\.\\d+\\.\\d+") ||
                    !isAllowedUrl(step[2]) || !isAllowedUrl(step[3])) stepUrlsValid = false;
        }
        if (!isAllowedUrl(manifestUrl) || (!patchUrl.isEmpty() && !isAllowedUrl(patchUrl)) ||
                (!fullUrl.isEmpty() && !isAllowedUrl(fullUrl)) || !stepUrlsValid) {
            call.reject("نشانی دریافت APK معتبر نیست.", "INVALID_APK_URL");
            return;
        }
        if (downloadActive) { call.reject("دانلود به‌روزرسانی در حال انجام است.", "DOWNLOAD_ACTIVE"); return; }
        pauseRequested = false;
        new Thread(() -> {
            File work = null;
            try {
                Context context = getContext();
                if (android.os.Build.VERSION.SDK_INT >= 26 &&
                        !context.getPackageManager().canRequestPackageInstalls()) {
                    Intent settings = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + context.getPackageName()));
                    settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(settings);
                    throw new IOException("برای نصب به‌روزرسانی، اجازه نصب برنامه از رفیقو را در تنظیمات فعال کن و دوباره دکمه دریافت را بزن.");
                }

                // Persistent (not cache, never wiped on start): a paused delta
                // resumes from its .part file. A paused full APK is only ever
                // resumed after a fresh explicit allowFullDownload=true.
                work = new File(context.getFilesDir(), "refigho-apk-update");
                if (!work.exists() && !work.mkdirs()) throw new IOException("ساخت پوشه موقت نصب ممکن نشد.");

                JSONObject manifest = new JSONObject(fetchText(manifestUrl, 1024 * 1024));
                if (!"refigho-apk-delta-v1".equals(manifest.optString("format")) ||
                        !"com.refigho.app".equals(manifest.optString("packageName"))) {
                    throw new IOException("مانیفست APK متعلق به رفیقو نیست.");
                }
                String targetVersion = manifest.optString("targetVersion", "");
                String targetSha = manifest.optString("targetSha256", "").toLowerCase(Locale.ROOT);
                long targetSize = manifest.optLong("targetSize", -1);
                long targetCode = manifest.optLong("targetVersionCode", -1);
                if (!targetVersion.matches("\\d+\\.\\d+\\.\\d+") ||
                        !targetSha.matches("[a-f0-9]{64}") || targetSize < 1 ||
                        targetSize > MAX_ARCHIVE_BYTES || targetCode < 1) {
                    throw new IOException("مشخصات نسخه جدید در مانیفست معتبر نیست.");
                }

                PackageManager pm = context.getPackageManager();
                PackageInfo installed = pm.getPackageInfo(context.getPackageName(),
                        android.os.Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES);
                long installedCode = android.os.Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
                if (installedCode >= targetCode) throw new IOException("این نسخه یا نسخه جدیدتر از قبل نصب شده است.");

                File currentApk = new File(context.getApplicationInfo().sourceDir);
                String installedSha = sha256(currentApk);
                String baseVersion = manifest.optString("baseVersion", "");
                String baseSha = manifest.optString("baseSha256", "").toLowerCase(Locale.ROOT);
                String mode = manifest.optString("mode", "");
                boolean exactBase = "bsdiff".equals(mode) && !baseVersion.isEmpty() &&
                        baseVersion.equals(installed.versionName) && baseSha.matches("[a-f0-9]{64}") &&
                        baseSha.equals(installedSha) && !patchUrl.isEmpty();

                File finalApk = new File(work, "full-" + targetSha + ".apk");
                String downloadMode;
                if (!deltaSteps.isEmpty()) {
                    try {
                        writeDownloadMeta(work, targetVersion, targetSha, "delta", installed.versionName);
                        File chainCurrent = currentApk;
                        String chainVersion = installed.versionName;
                        String chainSha = installedSha;
                        long chainCode = installedCode;
                        for (String[] step : deltaSteps) {
                            JSONObject stepManifest = new JSONObject(fetchText(step[2], 1024 * 1024));
                            String stepBase = stepManifest.optString("baseVersion", "");
                            String stepTarget = stepManifest.optString("targetVersion", "");
                            String stepBaseSha = stepManifest.optString("baseSha256", "").toLowerCase(Locale.ROOT);
                            String stepTargetSha = stepManifest.optString("targetSha256", "").toLowerCase(Locale.ROOT);
                            long stepTargetSize = stepManifest.optLong("targetSize", -1);
                            long stepTargetCode = stepManifest.optLong("targetVersionCode", -1);
                            String patchSha = stepManifest.optString("patchSha256", "").toLowerCase(Locale.ROOT);
                            long patchSize = stepManifest.optLong("patchSize", -1);
                            if (!"refigho-apk-delta-v1".equals(stepManifest.optString("format")) ||
                                    !"com.refigho.app".equals(stepManifest.optString("packageName")) ||
                                    !"bsdiff".equals(stepManifest.optString("mode")) ||
                                    !step[0].equals(stepBase) || !step[1].equals(stepTarget) ||
                                    !chainVersion.equals(stepBase) || !chainSha.equals(stepBaseSha) ||
                                    !stepTargetSha.matches("[a-f0-9]{64}") ||
                                    stepTargetSize < 1 || stepTargetSize > MAX_ARCHIVE_BYTES ||
                                    stepTargetCode <= chainCode || stepTargetCode > targetCode ||
                                    !patchSha.matches("[a-f0-9]{64}") || patchSize < 1 ||
                                    patchSize >= stepTargetSize) {
                                throw new IOException("گام دلتا " + step[0] + " به " + step[1] + " با فایل قبلی دقیقاً یکی نیست.");
                            }
                            File patch = new File(work, "patch-" + patchSha + ".patch");
                            downloadAndVerify(step[3], patch, patchSha, patchSize);
                            File next = new File(work, "chain-" + stepTargetSha + ".apk");
                            ApkDeltaPatcher.apply(chainCurrent, patch, next);
                            if (!next.isFile() || next.length() != stepTargetSize || !sha256(next).equals(stepTargetSha)) {
                                throw new IOException("بررسی سلامت گام دلتا " + stepTarget + " ناموفق بود.");
                            }
                            chainCurrent = next;
                            chainVersion = stepTarget;
                            chainSha = stepTargetSha;
                            chainCode = stepTargetCode;
                        }
                        if (!targetVersion.equals(chainVersion) || !targetSha.equals(chainSha) || chainCode != targetCode) {
                            throw new IOException("دلتای زنجیره‌ای به نسخه نهایی نمی‌رسد.");
                        }
                        finalApk = chainCurrent;
                        downloadMode = "delta";
                    } catch (DownloadPausedException paused) {
                        throw paused;
                    } catch (Throwable deltaError) {
                        if (!allowFullDownload || fullUrl.isEmpty()) {
                            throw new IOException("دلتای زنجیره‌ای کامل نشد و دانلود کامل خودکار شروع نشد: " +
                                    (deltaError.getMessage() == null ? "خطای دلتا" : deltaError.getMessage()), asException(deltaError));
                        }
                        writeDownloadMeta(work, targetVersion, targetSha, "full", installed.versionName);
                        if (finalApk.exists()) finalApk.delete();
                        downloadAndVerify(fullUrl, finalApk, targetSha, targetSize);
                        downloadMode = "full";
                    }
                } else if (exactBase) {
                    String patchSha = manifest.optString("patchSha256", "").toLowerCase(Locale.ROOT);
                    long patchSize = manifest.optLong("patchSize", -1);
                    if (!patchSha.matches("[a-f0-9]{64}") || patchSize < 1 || patchSize >= targetSize) {
                        throw new IOException("مشخصات دلتا APK معتبر نیست.");
                    }
                    writeDownloadMeta(work, targetVersion, targetSha, "delta", installed.versionName);
                    File patch = new File(work, "patch-" + patchSha + ".patch");
                    try {
                        downloadAndVerify(patchUrl, patch, patchSha, patchSize);
                        ApkDeltaPatcher.apply(currentApk, patch, finalApk);
                        downloadMode = "delta";
                    } catch (DownloadPausedException paused) {
                        throw paused;
                    } catch (Throwable deltaError) {
                        // Includes Error from delta patching classes. The full
                        // APK is used only after explicit user confirmation.
                        if (!allowFullDownload || fullUrl.isEmpty()) {
                            throw new IOException("دلتا کامل نشد و دانلود کامل خودکار شروع نشد: " +
                                    (deltaError.getMessage() == null ? "خطای دلتا" : deltaError.getMessage()), asException(deltaError));
                        }
                        writeDownloadMeta(work, targetVersion, targetSha, "full", installed.versionName);
                        if (finalApk.exists()) finalApk.delete();
                        downloadAndVerify(fullUrl, finalApk, targetSha, targetSize);
                        downloadMode = "full";
                    }
                } else {
                    if (!allowFullDownload) {
                        throw new IOException("FULL_CONFIRMATION_REQUIRED: برای نسخه نصب‌شده " +
                                installed.versionName + " دلتای مستقیم یا زنجیره‌ای تا " + targetVersion +
                                " پیدا نشد؛ بسته کامل فقط با تأیید روشن کاربر دانلود می‌شود.");
                    }
                    if (fullUrl.isEmpty()) throw new IOException("فایل APK کامل در دسترس نیست.");
                    writeDownloadMeta(work, targetVersion, targetSha, "full", installed.versionName);
                    downloadAndVerify(fullUrl, finalApk, targetSha, targetSize);
                    downloadMode = "full";
                }

                if (!finalApk.isFile() || finalApk.length() != targetSize || !sha256(finalApk).equals(targetSha)) {
                    throw new IOException("بررسی سلامت APK بازسازی‌شده ناموفق بود.");
                }

                int archiveFlags = android.os.Build.VERSION.SDK_INT >= 28
                        ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
                PackageInfo archive = pm.getPackageArchiveInfo(finalApk.getAbsolutePath(), archiveFlags);
                if (archive == null || !context.getPackageName().equals(archive.packageName) ||
                        !targetVersion.equals(archive.versionName)) {
                    throw new IOException("شناسه یا نسخه APK دریافت‌شده با رفیقو مطابقت ندارد.");
                }
                long archiveCode = android.os.Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
                if (archiveCode != targetCode || !sameSigningCertificate(installed, archive)) {
                    throw new IOException("نسخه یا امضای APK با برنامه نصب‌شده مطابقت ندارد؛ نصب برای امنیت متوقف شد.");
                }

                Uri apkUri = FileProvider.getUriForFile(context,
                        context.getPackageName() + ".fileprovider", finalApk);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(install);

                com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
                result.put("version", targetVersion);
                result.put("mode", downloadMode);
                result.put("size", finalApk.length());
                result.put("installerOpened", true);
                call.resolve(result);
            } catch (DownloadPausedException paused) {
                call.reject("دانلود متوقف شد؛ با دکمه ادامه از همان‌جا ادامه پیدا می‌کند.", "DOWNLOAD_PAUSED", paused);
            } catch (Throwable error) {
                String message = error.getMessage() == null ? "خطای ناشناخته" : error.getMessage();
                if (message.startsWith("FULL_CONFIRMATION_REQUIRED:")) {
                    call.reject(message, "FULL_CONFIRMATION_REQUIRED", asException(error));
                } else {
                    call.reject("آماده‌سازی نصب APK ناموفق بود: " + message,
                            "APK_UPDATE_FAILED", asException(error));
                }
            }
        }, "RefighoApkInstaller").start();
    }

    private void writeDownloadMeta(File work, String targetVersion, String targetSha,
                                   String mode, String baseVersion) {
        try {
            JSONObject meta = new JSONObject();
            meta.put("targetVersion", targetVersion);
            meta.put("targetSha256", targetSha);
            meta.put("mode", mode);
            meta.put("baseVersion", baseVersion == null ? "" : baseVersion);
            try (FileOutputStream metaOut = new FileOutputStream(new File(work, "download-meta.json"))) {
                metaOut.write(meta.toString().getBytes("UTF-8"));
            }
        } catch (Exception ignored) {}
    }

    // PluginCall.reject only accepts Exception; wrap Errors so a native/R8
    // failure rejects the JS call instead of crashing the process.
    private static Exception asException(Throwable error) {
        if (error instanceof Exception) return (Exception) error;
        return new Exception(error == null ? "unknown" : String.valueOf(error.getMessage()), error);
    }

    private String fetchText(String source, int maxBytes) throws Exception {
        String current = source;
        for (int hop = 0; hop < 8; hop++) {
            if (!isAllowedUrl(current)) throw new IOException("Update manifest redirect host is not allowed");
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Refigho-Android-Updater/1.2");
            int status = c.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = c.getHeaderField("Location");
                c.disconnect();
                if (location == null) throw new IOException("Invalid manifest redirect");
                current = new URL(new URL(current), location).toString();
                continue;
            }
            if (status < 200 || status >= 300) {
                c.disconnect();
                throw new IOException("Manifest download failed with HTTP " + status);
            }
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > maxBytes) throw new IOException("APK manifest is too large");
                    out.write(buffer, 0, n);
                }
                return out.toString("UTF-8");
            } finally {
                c.disconnect();
            }
        }
        throw new IOException("Too many manifest redirects");
    }

    private boolean sameSigningCertificate(PackageInfo installed, PackageInfo archive) throws Exception {
        Signature[] oldSigners;
        Signature[] newSigners;
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            SigningInfo oldInfo = installed.signingInfo;
            SigningInfo newInfo = archive.signingInfo;
            if (oldInfo == null || newInfo == null) return false;
            oldSigners = oldInfo.getApkContentsSigners();
            newSigners = newInfo.getApkContentsSigners();
        } else {
            oldSigners = installed.signatures;
            newSigners = archive.signatures;
        }
        if (oldSigners == null || newSigners == null || oldSigners.length == 0 || newSigners.length == 0) return false;
        java.util.Set<String> oldHashes = new java.util.HashSet<>();
        java.util.Set<String> newHashes = new java.util.HashSet<>();
        for (Signature s : oldSigners) oldHashes.add(toHex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
        for (Signature s : newSigners) newHashes.add(toHex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
        return oldHashes.equals(newHashes);
    }

    private String currentWebVersion(Context context) throws Exception {
        String activePath = getBridge() == null ? null : getBridge().getServerBasePath();
        String binaryVersion = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        if (activePath == null || activePath.trim().isEmpty()) return binaryVersion;
        String stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("web_version", "");
        return stored != null && !stored.isEmpty() ? stored : binaryVersion;
    }

    private boolean isAllowedUrl(String value) {
        try {
            URL u = new URL(value);
            String h = u.getHost().toLowerCase(Locale.ROOT);
            return "https".equalsIgnoreCase(u.getProtocol()) &&
                (h.equals("tapnfc.ir") || h.equals("refigho.ai.studio") || h.equals("github.com") || h.equals("objects.githubusercontent.com") ||
                 h.equals("release-assets.githubusercontent.com") || h.equals("github-releases.githubusercontent.com"));
        } catch (Exception e) { return false; }
    }

    private void publishDownloadProgress(String stage, long downloaded, long total, long speedBytesPerSecond, boolean paused) {
        com.getcapacitor.JSObject event = new com.getcapacitor.JSObject();
        event.put("stage", stage);
        event.put("bytesDownloaded", downloaded);
        event.put("totalBytes", total);
        event.put("percent", total > 0 ? Math.min(100, (int) ((downloaded * 100L) / total)) : -1);
        event.put("speedBytesPerSecond", speedBytesPerSecond);
        event.put("paused", paused);
        notifyListeners("downloadProgress", event);
    }

    private void downloadAndVerify(String source, File target, String expected, long expectedSize) throws Exception {
        File partial = new File(target.getAbsolutePath() + ".part");
        Throwable lastError = null;
        String progressStage = target.getName().startsWith("patch-") ? "apk-delta"
                : target.getName().startsWith("full-") ? "apk-full" : "web";
        downloadActive = true;
        try {
            for (int attempt = 1; attempt <= 4; attempt++) {
                if (pauseRequested) throw new DownloadPausedException();
                String current = source;
                HttpURLConnection c = null;
                try {
                    for (int hop = 0; hop < 8; hop++) {
                        if (!isAllowedUrl(current)) throw new IOException("Update redirect host is not allowed");
                        c = (HttpURLConnection) new URL(current).openConnection();
                        activeConnection = c;
                        c.setInstanceFollowRedirects(false);
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(60000);
                        c.setRequestProperty("User-Agent", "Refigho-Updater/1.4");
                        c.setRequestProperty("Accept-Encoding", "identity");
                        long offset = partial.isFile() ? partial.length() : 0L;
                        if (expectedSize > 0 && offset > expectedSize) { partial.delete(); offset = 0L; }
                        if (offset > 0) c.setRequestProperty("Range", "bytes=" + offset + "-");
                        int code = c.getResponseCode();
                        if (pauseRequested) throw new DownloadPausedException();
                        if (code >= 300 && code < 400) {
                            String loc = c.getHeaderField("Location");
                            c.disconnect(); c = null; activeConnection = null;
                            if (loc == null) throw new IOException("Invalid download redirect");
                            current = new URL(new URL(current), loc).toString();
                            continue;
                        }
                        if (code == 416 && partial.isFile()) {
                            if (sha256(partial).equals(expected)) {
                                if (target.exists()) target.delete();
                                if (!partial.renameTo(target)) throw new IOException("Cannot finalize resumed update");
                                return;
                            }
                            partial.delete();
                            throw new IOException("Server rejected the resume range; restarting download");
                        }
                        if (code != 200 && code != 206) throw new IOException("Download failed with HTTP " + code);
                        boolean append = code == 206 && offset > 0;
                        if (code == 206 && offset > 0) {
                            String contentRange = c.getHeaderField("Content-Range");
                            if (contentRange == null || !contentRange.startsWith("bytes " + offset + "-")) throw new IOException("Invalid resumed download range");
                        }
                        if (!append && partial.exists() && !partial.delete()) throw new IOException("Cannot restart partial download");
                        long total = append ? offset : 0L;
                        long responseLength = c.getContentLengthLong();
                        // The proxy/CDN often strips Content-Length (chunked), so
                        // the known size from the manifest/release wins: total,
                        // percent and remaining size are always shown.
                        long expectedTotal = expectedSize > 0 ? expectedSize
                                : responseLength > 0 ? (append ? offset + responseLength : responseLength) : -1L;
                        long lastProgressAt = 0L;
                        long speedWindowStart = System.currentTimeMillis();
                        long speedWindowBytes = total;
                        long speed = 0L;
                        publishDownloadProgress(progressStage, total, expectedTotal, 0L, false);
                        try (InputStream in = new BufferedInputStream(c.getInputStream(), 131072);
                             FileOutputStream out = new FileOutputStream(partial, append)) {
                            byte[] buffer = new byte[131072]; int n;
                            while ((n = in.read(buffer)) != -1) {
                                if (pauseRequested) {
                                    out.flush();
                                    publishDownloadProgress(progressStage, total, expectedTotal, 0L, true);
                                    throw new DownloadPausedException();
                                }
                                total += n;
                                if (total > MAX_ARCHIVE_BYTES) throw new IOException("Update archive is too large");
                                out.write(buffer, 0, n);
                                long now = System.currentTimeMillis();
                                if (now - lastProgressAt >= 250L) {
                                    long windowMs = now - speedWindowStart;
                                    if (windowMs >= 500L) {
                                        speed = (total - speedWindowBytes) * 1000L / windowMs;
                                        speedWindowStart = now;
                                        speedWindowBytes = total;
                                    }
                                    publishDownloadProgress(progressStage, total, expectedTotal, speed, false);
                                    lastProgressAt = now;
                                }
                            }
                        }
                        publishDownloadProgress(progressStage, total, expectedTotal, 0L, false);
                        c.disconnect(); c = null; activeConnection = null;
                        if (expectedSize > 0 && total != expectedSize)
                            throw new IOException("Downloaded file is incomplete (" + total + "/" + expectedSize + ")");
                        String actual = sha256(partial);
                        if (!actual.equals(expected)) {
                            // A corrupt partial can never resume into a valid file.
                            partial.delete();
                            throw new IOException("Downloaded file SHA-256 verification failed");
                        }
                        if (target.exists() && !target.delete()) throw new IOException("Cannot replace previous update archive");
                        if (!partial.renameTo(target)) throw new IOException("Cannot finalize downloaded update");
                        return;
                    }
                    throw new IOException("Too many redirects");
                } catch (DownloadPausedException paused) {
                    throw paused;
                } catch (Throwable error) {
                    if (pauseRequested) throw new DownloadPausedException();
                    lastError = error;
                    if (attempt < 4) {
                        try { Thread.sleep(700L * attempt); } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw interrupted; }
                    }
                } finally { if (c != null) c.disconnect(); activeConnection = null; }
            }
            if (lastError instanceof Exception) throw (Exception) lastError;
            throw new IOException(lastError == null ? "Update download failed" : String.valueOf(lastError.getMessage()), lastError);
        } finally {
            downloadActive = false;
            activeConnection = null;
        }
    }

    private void unzipSafely(File zip, File outDir) throws Exception {
        int count = 0; long total = 0;
        try (ZipInputStream zis = new ZipInputStream(new FileInputStream(zip))) {
            ZipEntry entry;
            byte[] buffer = new byte[32768];
            while ((entry = zis.getNextEntry()) != null) {
                if (++count > MAX_ENTRIES) throw new IOException("Too many files in update");
                File out = safeChild(outDir, entry.getName());
                if (entry.isDirectory()) { if (!out.mkdirs() && !out.isDirectory()) throw new IOException("Cannot create directory"); }
                else {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("Cannot create folder");
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buffer)) != -1) {
                            total += n;
                            if (total > MAX_ARCHIVE_BYTES) throw new IOException("Unpacked update is too large");
                            fos.write(buffer, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private File safeChild(File root, String relative) throws Exception {
        if (relative == null || relative.trim().isEmpty() || relative.startsWith("/") || relative.contains("\\")) throw new IOException("Unsafe update path");
        File child = new File(root, relative);
        String base = root.getCanonicalPath() + File.separator;
        if (!child.getCanonicalPath().startsWith(base)) throw new IOException("Unsafe update path");
        return child;
    }

    private JSONObject readManifest(File dir) throws Exception {
        File f = new File(dir, "__refigho_update_manifest.json");
        if (!f.isFile()) throw new IOException("Update manifest missing");
        byte[] bytes = readLimited(f, 1024 * 1024);
        return new JSONObject(new String(bytes, "UTF-8"));
    }

    private byte[] readLimited(File f, int limit) throws Exception {
        try (InputStream in = new FileInputStream(f); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] b = new byte[8192]; int n; int total = 0;
            while ((n = in.read(b)) != -1) { total += n; if (total > limit) throw new IOException("Manifest too large"); out.write(b, 0, n); }
            return out.toByteArray();
        }
    }

    private void verifyManifestFiles(File root, JSONObject manifest) throws Exception {
        JSONArray files = manifest.optJSONArray("files");
        if (files == null) throw new IOException("Manifest file list missing");
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.getJSONObject(i);
            File f = safeChild(root, item.getString("path"));
            if (!f.isFile() || !sha256(f).equals(item.getString("sha256"))) throw new IOException("File integrity check failed: " + item.optString("path"));
        }
    }

    private String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[65536]; int n; while ((n = in.read(b)) != -1) md.update(b, 0, n);
        }
        return toHex(md.digest());
    }

    private String toHex(byte[] b) {
        StringBuilder s = new StringBuilder(); for (byte v : b) s.append(String.format(Locale.ROOT, "%02x", v & 0xff)); return s.toString();
    }

    private void copyAssetsDirectory(Context context, String assetPath, File target) throws Exception {
        String[] names = context.getAssets().list(assetPath);
        if (names == null) return;
        for (String name : names) {
            String childPath = assetPath + "/" + name;
            String[] nested = context.getAssets().list(childPath);
            File dest = safeChild(target, name);
            if (nested != null && nested.length > 0) {
                if (!dest.exists() && !dest.mkdirs()) throw new IOException("Cannot create asset folder");
                copyAssetsDirectory(context, childPath, dest);
            } else {
                File parent = dest.getParentFile(); if (parent != null && !parent.exists()) parent.mkdirs();
                try (InputStream in = context.getAssets().open(childPath); FileOutputStream out = new FileOutputStream(dest)) {
                    byte[] b = new byte[32768]; int n; while ((n = in.read(b)) != -1) out.write(b, 0, n);
                }
            }
        }
    }

    private void copyDirectoryContents(File source, File target, String skipName) throws Exception {
        if (!target.exists() && !target.mkdirs()) throw new IOException("Cannot create copy target");
        File[] children = source.listFiles(); if (children == null) return;
        for (File child : children) {
            if (skipName != null && child.getName().equals(skipName)) continue;
            File dest = safeChild(target, child.getName());
            if (child.isDirectory()) copyDirectoryContents(child, dest, null);
            else {
                File parent = dest.getParentFile(); if (parent != null && !parent.exists()) parent.mkdirs();
                try (InputStream in = new FileInputStream(child); FileOutputStream out = new FileOutputStream(dest)) {
                    byte[] b = new byte[32768]; int n; while ((n = in.read(b)) != -1) out.write(b, 0, n);
                }
            }
        }
    }

    private void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) { File[] children = f.listFiles(); if (children != null) for (File c : children) deleteRecursively(c); }
        f.delete();
    }
}
