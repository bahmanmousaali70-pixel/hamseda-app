package com.refigho.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.Bridge;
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
    private volatile HttpURLConnection activeConnection;
    private volatile boolean cancelRequested = false;

    @PluginMethod
    public void installBundle(PluginCall call) {
        final String url = call.getString("url", "");
        final String sha = call.getString("sha256", "").toLowerCase(Locale.ROOT);
        final String version = call.getString("version", "");
        final String mode = call.getString("mode", "");
        final String baseVersion = call.getString("baseVersion", "");
        if (!isAllowedUrl(url) || !sha.matches("[a-f0-9]{64}") || !version.matches("\\d+\\.\\d+\\.\\d+") || !(mode.equals("full") || mode.equals("delta"))) {
            call.reject("اطلاعات بسته به‌روزرسانی معتبر نیست.", "INVALID_UPDATE");
            return;
        }
        cancelRequested = false;
        new Thread(() -> {
            File work = null;
            try {
                Context context = getContext();
                File root = new File(context.getFilesDir(), "refigho-web-updates");
                if (!root.exists() && !root.mkdirs()) throw new IOException("Cannot create update directory");
                work = new File(root, ".staging-" + UUID.randomUUID());
                if (!work.mkdirs()) throw new IOException("Cannot create staging directory");
                File archive = new File(work, "update.zip");
                downloadAndVerify(url, archive, sha);
                if (cancelRequested) throw new IOException("DOWNLOAD_CANCELLED");
                File unpacked = new File(work, "unpacked");
                if (!unpacked.mkdirs()) throw new IOException("Cannot create extraction directory");
                unzipSafely(archive, unpacked);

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
                        throw new IOException("نسخه پایه دلتا با محتوای نصب‌شده سازگار نیست؛ بسته کامل دانلود نشد.");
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

                if (cancelRequested) throw new IOException("DOWNLOAD_CANCELLED");
                File destination = new File(root, version);
                if (destination.exists()) deleteRecursively(destination);
                if (!payload.renameTo(destination)) {
                    copyDirectoryContents(payload, destination, null);
                    if (!destination.isDirectory()) throw new IOException("Cannot finalize update");
                }

                final String path = destination.getAbsolutePath();
                SharedPreferences webPrefs = context.getSharedPreferences(WEB_PREFS, Context.MODE_PRIVATE);
                webPrefs.edit().putString(SERVER_PATH_KEY, path).commit();
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("web_version", version).commit();

                com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
                result.put("version", version);
                result.put("mode", mode);
                result.put("path", path);
                call.resolve(result);
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    try {
                        Bridge bridge = getBridge();
                        if (bridge != null) {
                            if (bridge.getWebView() != null) {
                                bridge.getWebView().clearCache(true);
                            }
                            // setServerBasePath updates localServer.hostFiles(path) and loads bridge appUrl once.
                            bridge.setServerBasePath(path);
                        }
                    } catch (Exception ignored) {
                    }
                }, 250);
            } catch (Throwable error) {
                String message = error.getMessage() == null ? "خطای ناشناخته" : error.getMessage();
                Exception wrapped = error instanceof Exception ? (Exception) error : new Exception(error);
                if (cancelRequested) call.reject("دانلود به درخواست شما متوقف شد.", "DOWNLOAD_CANCELLED");
                else call.reject("به‌روزرسانی اعمال نشد: " + message, "UPDATE_FAILED", wrapped);
            } finally {
                activeConnection = null;
                if (work != null) deleteRecursively(work);
            }
        }, "RefighoUpdater").start();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        try {
            Context context = getContext();
            String binaryVersion = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), 0).versionName;
            String installedVersion = currentWebVersion(context);
            String activePath = getBridge() == null ? null : getBridge().getServerBasePath();
            boolean hasOverride = activePath != null && !activePath.trim().isEmpty()
                    && new File(activePath).isDirectory();
            com.getcapacitor.JSObject res = new com.getcapacitor.JSObject();
            res.put("installedVersion", installedVersion == null ? "0.0.0" : installedVersion);
            res.put("binaryVersion", binaryVersion == null ? "0.0.0" : binaryVersion);
            res.put("hasWebOverride", hasOverride);
            call.resolve(res);
        } catch (Throwable error) {
            Exception wrapped = error instanceof Exception ? (Exception) error : new Exception(error);
            call.reject("خواندن وضعیت نسخه وب ناموفق بود.", "STATUS_ERROR", wrapped);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelRequested = true;
        HttpURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        call.resolve();
    }

    @PluginMethod
    public void getApkUpdateStatus(PluginCall call) {
        try {
            Context context = getContext();
            String binaryVersion = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), 0).versionName;
            SharedPreferences state = context.getSharedPreferences("refigho_apk_update_state", Context.MODE_PRIVATE);
            String preparedTag = state.getString("prepared_tag", "");
            String preparedPath = state.getString("prepared_apk", "");
            String preparedVersion = preparedTag.startsWith("dev-v")
                    ? preparedTag.substring("dev-v".length())
                    : preparedTag;
            File preparedFile = preparedPath != null && !preparedPath.trim().isEmpty() ? new File(preparedPath) : null;
            boolean preparedReady = preparedFile != null
                    && preparedFile.isFile()
                    && preparedFile.length() > 0
                    && !preparedVersion.isEmpty()
                    && compareVersionStrings(preparedVersion, binaryVersion == null ? "0.0.0" : binaryVersion) > 0;
            boolean canInstallPackages = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || context.getPackageManager().canRequestPackageInstalls();
            boolean workerActive = false;
            try {
                List<WorkInfo> infos = WorkManager.getInstance(context.getApplicationContext())
                        .getWorkInfosForUniqueWork("refigho-foreground-update-check")
                        .get();
                if (infos != null) {
                    for (WorkInfo info : infos) {
                        if (info.getState() == WorkInfo.State.RUNNING || info.getState() == WorkInfo.State.ENQUEUED) {
                            workerActive = true;
                            break;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
            com.getcapacitor.JSObject res = new com.getcapacitor.JSObject();
            res.put("binaryVersion", binaryVersion == null ? "0.0.0" : binaryVersion);
            res.put("preparedTag", preparedTag);
            res.put("preparedVersion", preparedVersion);
            res.put("preparedReady", preparedReady);
            res.put("canRequestPackageInstalls", canInstallPackages);
            res.put("workerActive", workerActive);
            call.resolve(res);
        } catch (Throwable error) {
            Exception wrapped = error instanceof Exception ? (Exception) error : new Exception(error);
            call.reject("بررسی وضعیت نصب اصلی APK ناموفق بود.", "APK_STATUS_ERROR", wrapped);
        }
    }

    @PluginMethod
    public void installOrCheckApkUpdate(PluginCall call) {
        try {
            Context context = getContext();
            String binaryVersion = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), 0).versionName;
            SharedPreferences state = context.getSharedPreferences("refigho_apk_update_state", Context.MODE_PRIVATE);
            String preparedTag = state.getString("prepared_tag", "");
            String preparedPath = state.getString("prepared_apk", "");
            String preparedVersion = preparedTag.startsWith("dev-v")
                    ? preparedTag.substring("dev-v".length())
                    : preparedTag;
            File preparedFile = preparedPath != null && !preparedPath.trim().isEmpty() ? new File(preparedPath) : null;
            boolean preparedReady = preparedFile != null
                    && preparedFile.isFile()
                    && preparedFile.length() > 0
                    && !preparedVersion.isEmpty()
                    && compareVersionStrings(preparedVersion, binaryVersion == null ? "0.0.0" : binaryVersion) > 0;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.getPackageManager().canRequestPackageInstalls()) {
                if (!preparedReady) {
                    OneTimeWorkRequest bgRequest = new OneTimeWorkRequest.Builder(GithubUpdateWorker.class).build();
                    WorkManager.getInstance(context.getApplicationContext()).enqueueUniqueWork(
                            "refigho-foreground-update-check",
                            ExistingWorkPolicy.REPLACE,
                            bgRequest
                    );
                }
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (getActivity() != null) {
                    getActivity().startActivity(permIntent);
                } else {
                    context.startActivity(permIntent);
                }
                com.getcapacitor.JSObject res = new com.getcapacitor.JSObject();
                res.put("action", "permission_required");
                res.put("preparedReady", preparedReady);
                res.put("preparedVersion", preparedVersion);
                call.resolve(res);
                return;
            }

            if (preparedReady) {
                Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", preparedFile);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (getActivity() != null) {
                    getActivity().startActivity(install);
                } else {
                    context.startActivity(install);
                }
                com.getcapacitor.JSObject res = new com.getcapacitor.JSObject();
                res.put("action", "installer_opened");
                res.put("preparedReady", true);
                res.put("preparedVersion", preparedVersion);
                call.resolve(res);
                return;
            }

            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(GithubUpdateWorker.class).build();
            WorkManager.getInstance(context.getApplicationContext()).enqueueUniqueWork(
                    "refigho-foreground-update-check",
                    ExistingWorkPolicy.REPLACE,
                    request
            );
            com.getcapacitor.JSObject res = new com.getcapacitor.JSObject();
            res.put("action", "checking");
            res.put("preparedReady", false);
            res.put("preparedVersion", preparedVersion);
            call.resolve(res);
        } catch (Throwable error) {
            Exception wrapped = error instanceof Exception ? (Exception) error : new Exception(error);
            call.reject("شروع به‌روزرسانی اصلی APK ناموفق بود: " + error.getMessage(), "APK_INSTALL_ERROR", wrapped);
        }
    }

    private String currentWebVersion(Context context) throws Exception {
        String activePath = getBridge() == null ? null : getBridge().getServerBasePath();
        String binaryVersion = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        SharedPreferences updatePrefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String stored = updatePrefs.getString("web_version", "");

        // An APK update carries a fresh bundled web app, but Android preserves app
        // preferences and the old Capacitor serverBasePath across package updates.
        // If that override is older than the installed APK, it is stale: clear it
        // before building a delta so both the version check and copied base files
        // refer to the same bundled web content.
        // Capacitor sets basePath to "public" when hosting bundled APK assets.
        // Only an absolute filesystem path represents an applied OTA web bundle override.
        boolean isFileOverride = activePath != null && !activePath.trim().isEmpty()
            && !"public".equals(activePath) && new File(activePath).isAbsolute();
        boolean hasActiveDirectory = isFileOverride && new File(activePath).isDirectory();
        if (hasActiveDirectory && (stored == null || stored.trim().isEmpty()
                || compareVersionStrings(stored, binaryVersion) < 0)) {
            context.getSharedPreferences(WEB_PREFS, Context.MODE_PRIVATE).edit()
                .remove(SERVER_PATH_KEY).commit();
            updatePrefs.edit().remove("web_version").commit();
            new Handler(Looper.getMainLooper()).post(() -> {
                try {
                    Bridge bridge = getBridge();
                    if (bridge != null && bridge.getServerBasePath() != null && !"public".equals(bridge.getServerBasePath())) {
                        bridge.setServerAssetPath("public");
                    }
                } catch (Throwable ignored) {
                }
            });
            return binaryVersion;
        }
        if (hasActiveDirectory) return stored;
        if (isFileOverride) {
            context.getSharedPreferences(WEB_PREFS, Context.MODE_PRIVATE).edit()
                .remove(SERVER_PATH_KEY).commit();
            updatePrefs.edit().remove("web_version").commit();
            new Handler(Looper.getMainLooper()).post(() -> {
                try {
                    Bridge bridge = getBridge();
                    if (bridge != null && bridge.getServerBasePath() != null && !"public".equals(bridge.getServerBasePath())) {
                        bridge.setServerAssetPath("public");
                    }
                } catch (Throwable ignored) {
                }
            });
        } else if (stored != null && !stored.trim().isEmpty()) {
            updatePrefs.edit().remove("web_version").commit();
        }
        return binaryVersion;
    }

    private int compareVersionStrings(String left, String right) {
        String[] a = left.split("\\.");
        String[] b = right.split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int av = i < a.length ? parseVersionPart(a[i]) : 0;
            int bv = i < b.length ? parseVersionPart(b[i]) : 0;
            if (av != bv) return Integer.compare(av, bv);
        }
        return 0;
    }

    private int parseVersionPart(String value) {
        try { return Integer.parseInt(value.replaceAll("[^0-9].*$", "")); }
        catch (Exception ignored) { return 0; }
    }

    private boolean isAllowedUrl(String value) {
        try {
            URL u = new URL(value);
            String h = u.getHost().toLowerCase(Locale.ROOT);
            return "https".equalsIgnoreCase(u.getProtocol()) &&
                (h.equals("github.com") || h.equals("objects.githubusercontent.com") ||
                 h.equals("release-assets.githubusercontent.com") || h.equals("github-releases.githubusercontent.com"));
        } catch (Exception e) { return false; }
    }

    private void downloadAndVerify(String source, File target, String expected) throws Exception {
        String current = source;
        HttpURLConnection c = null;
        long received = 0;
        try {
            for (int hop = 0; hop < 8; hop++) {
                if (cancelRequested) throw new IOException("DOWNLOAD_CANCELLED");
                if (!isAllowedUrl(current)) throw new IOException("Update redirect host is not allowed");
                c = (HttpURLConnection) new URL(current).openConnection();
                activeConnection = c;
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(20000);
                c.setReadTimeout(120000);
                c.setRequestProperty("User-Agent", "Refigho-Updater/1.0");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect(); c = null; activeConnection = null;
                    if (loc == null) throw new IOException("Invalid download redirect");
                    current = new URL(new URL(current), loc).toString();
                    continue;
                }
                if (code != 200) throw new IOException("Download failed with HTTP " + code);
                long contentLength = c.getContentLengthLong();
                notifyDownloadProgress(0, contentLength);
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buffer = new byte[65536]; int n;
                    while ((n = in.read(buffer)) != -1) {
                        if (cancelRequested) throw new IOException("DOWNLOAD_CANCELLED");
                        received += n;
                        if (received > MAX_ARCHIVE_BYTES) throw new IOException("Update archive is too large");
                        digest.update(buffer, 0, n); out.write(buffer, 0, n);
                        notifyDownloadProgress(received, contentLength);
                    }
                }
                if (cancelRequested) throw new IOException("DOWNLOAD_CANCELLED");
                String actual = toHex(digest.digest());
                if (!actual.equals(expected)) throw new IOException("SHA-256 verification failed");
                notifyDownloadProgress(received, contentLength > 0 ? contentLength : received);
                return;
            }
            throw new IOException("Too many redirects");
        } finally {
            activeConnection = null;
            if (c != null) c.disconnect();
            if (cancelRequested) target.delete();
        }
    }

    private void notifyDownloadProgress(long received, long total) {
        com.getcapacitor.JSObject data = new com.getcapacitor.JSObject();
        data.put("received", received);
        data.put("total", total);
        data.put("percent", total > 0 ? Math.min(100, (int) ((received * 100L) / total)) : -1);
        notifyListeners("downloadProgress", data);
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
