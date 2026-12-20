package com.refigho.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class GithubUpdateWorker extends Worker {
    private static final String CHANNEL_ID = "refigho_apk_updates";
    private static final String RELEASES_URL = "https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app/releases?per_page=100&page=";
    private static final long MAX_APK_BYTES = 512L * 1024L * 1024L;

    public GithubUpdateWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

    @NonNull @Override public Result doWork() {
        HttpURLConnection c = null;
        File work = null;
        try {
            Context context = getApplicationContext();
            JSONArray releases = fetchReleases();
            // Downloads must go through the TapNFC proxy first (github.com DNS
            // is unreliable in Iran); GitHub URLs stay only as download fallback.
            for(int i=0;i<releases.length();i++){
                JSONArray relAssets=releases.getJSONObject(i).optJSONArray("assets");
                if(relAssets==null) continue;
                for(int j=0;j<relAssets.length();j++){
                    JSONObject asset=relAssets.getJSONObject(j);
                    long assetId=asset.optLong("id",0);
                    if(assetId>0){
                        asset.put("github_download_url",asset.optString("browser_download_url",""));
                        asset.put("browser_download_url","https://tapnfc.ir/refigho-api/api/updates/assets/"+assetId);
                    }
                }
            }
            JSONObject selected = null;
            String selectedVersion = "0.0.0";
            for(int i=0;i<releases.length();i++){
                JSONObject r=releases.getJSONObject(i);
                String tag=r.optString("tag_name","");
                if(!r.optBoolean("prerelease",false) || r.optBoolean("draft",false) || !tag.startsWith("dev-v")) continue;
                String candidateVersion=tag.substring("dev-v".length());
                if(selected==null || isNewer(candidateVersion,selectedVersion)){
                    selected=r;
                    selectedVersion=candidateVersion;
                }
            }
            if(selected==null) return Result.success();
            String tag=selected.optString("tag_name","");
            String targetVersion=tag.substring("dev-v".length());
            String installedVersion=context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionName;
            if(!isNewer(targetVersion,installedVersion)) return Result.success();

            JSONArray assets=selected.optJSONArray("assets");
            JSONObject manifestAsset=findAsset(assets,"update-manifest.json");
            if(manifestAsset==null) return Result.success();
            // Keep the prepared APK under the cache root declared in
            // file_paths.xml; FileProvider rejects paths outside its roots.
            work=new File(new File(context.getCacheDir(),"refigho-apk-update"),"background-"+System.currentTimeMillis());
            if(!work.mkdirs()) throw new IOException("Cannot create update cache");
            File manifestFile=new File(work,"update-manifest.json");
            downloadWithFallback(manifestAsset,manifestFile,2*1024*1024);
            JSONObject manifest=new JSONObject(readText(new FileInputStream(manifestFile),2*1024*1024));
            if(!"refigho-apk-delta-v1".equals(manifest.optString("format","")) ||
               !context.getPackageName().equals(manifest.optString("packageName","")) ||
               !targetVersion.equals(manifest.optString("targetVersion",""))) throw new IOException("Invalid update manifest");

            android.content.SharedPreferences updatePrefs=context.getSharedPreferences("refigho_apk_update_state",Context.MODE_PRIVATE);
            String preparedPath=updatePrefs.getString("prepared_apk","");
            if(tag.equals(updatePrefs.getString("prepared_tag","")) && !preparedPath.isEmpty()){
                File prepared=new File(preparedPath);
                if(prepared.isFile() && isFileProviderPath(context,prepared)){
                    try{ verifyTarget(context,prepared,manifest); showInstallNotification(context,prepared,targetVersion,tag); return Result.success(); }
                    catch(Throwable stale){ android.util.Log.w("RefighoUpdater","Previously prepared APK is no longer valid",stale); }
                }
            }

            File readyApk=null;
            try {
                // Exact direct or chained delta only. For example an installed
                // 1677 phone follows 1677 -> 1678 -> 1679. The background
                // worker can never ask for full-download confirmation, so it
                // must never silently download the full APK.
                List<JSONObject> edges=new ArrayList<>();
                for(int i=0;i<releases.length();i++){
                    JSONObject release=releases.getJSONObject(i);
                    String releaseTag=release.optString("tag_name","");
                    if(!release.optBoolean("prerelease",false) || release.optBoolean("draft",false) ||
                       !releaseTag.startsWith("dev-v")) continue;
                    String version=releaseTag.substring("dev-v".length());
                    if(!isNewer(version,installedVersion) || isNewer(version,targetVersion)) continue;
                    JSONArray releaseAssets=release.optJSONArray("assets");
                    JSONObject edgeManifestAsset=findAsset(releaseAssets,"update-manifest.json");
                    JSONObject edgePatchAsset=findAsset(releaseAssets,"refigho.apk.patch");
                    if(edgeManifestAsset==null || edgePatchAsset==null) continue;
                    try {
                        File edgeManifestFile=new File(work,"manifest-"+version+".json");
                        downloadWithFallback(edgeManifestAsset,edgeManifestFile,2*1024*1024);
                        JSONObject edge=new JSONObject(readText(new FileInputStream(edgeManifestFile),2*1024*1024));
                        if(!"refigho-apk-delta-v1".equals(edge.optString("format","")) ||
                           !context.getPackageName().equals(edge.optString("packageName","")) ||
                           !"bsdiff".equals(edge.optString("mode","")) ||
                           !version.equals(edge.optString("targetVersion",""))) continue;
                        edge.put("_patchAsset",edgePatchAsset);
                        edges.add(edge);
                    } catch(Throwable edgeError) {
                        android.util.Log.w("RefighoUpdater","Delta manifest unavailable for "+version,edgeError);
                    }
                }
                edges.sort(Comparator.comparing(edge -> edge.optString("targetVersion",""),
                        (a,b) -> isNewer(a,b) ? 1 : isNewer(b,a) ? -1 : 0));

                File chainCurrent=new File(context.getPackageManager().getApplicationInfo(context.getPackageName(),0).sourceDir);
                String chainVersion=installedVersion;
                String chainSha=sha256(chainCurrent);
                while(!targetVersion.equals(chainVersion)){
                    JSONObject edge=null;
                    for(JSONObject candidate:edges){
                        String candidateTarget=candidate.optString("targetVersion","");
                        if(chainVersion.equals(candidate.optString("baseVersion","")) &&
                           isNewer(candidateTarget,chainVersion) && !isNewer(candidateTarget,targetVersion)){
                            edge=candidate;
                            break;
                        }
                    }
                    if(edge==null) throw new IOException("No exact delta path from "+installedVersion+" to "+targetVersion);
                    if(!chainSha.equalsIgnoreCase(edge.optString("baseSha256","")))
                        throw new IOException("Delta base APK hash mismatch at "+chainVersion);
                    JSONObject patchAsset=edge.getJSONObject("_patchAsset");
                    File patch=new File(work,"update-"+edge.optString("targetVersion","")+".patch");
                    downloadWithFallback(patchAsset,patch,MAX_APK_BYTES);
                    if(patch.length()<1 || patch.length()>=edge.optLong("targetSize",0) ||
                       !sha256(patch).equalsIgnoreCase(edge.optString("patchSha256","")))
                        throw new IOException("Patch verification failed at "+chainVersion);
                    File reconstructed=new File(work,"refigho-"+edge.optString("targetVersion","")+".apk");
                    ApkDeltaPatcher.apply(chainCurrent,patch,reconstructed);
                    verifyTarget(context,reconstructed,edge);
                    chainCurrent=reconstructed;
                    chainVersion=edge.optString("targetVersion","");
                    chainSha=edge.optString("targetSha256","");
                }
                verifyTarget(context,chainCurrent,manifest);
                readyApk=chainCurrent;
            } catch(Throwable patchError) {
                // Error (e.g. NoClassDefFoundError from R8-stripped delta
                // classes) must stop here, never kill the process and never
                // fall back silently to the full APK.
                android.util.Log.w("RefighoUpdater","Exact delta path unavailable; full APK not downloaded in background",patchError);
                return Result.success();
            }
            if(readyApk==null) return Result.success();
            showInstallNotification(context,readyApk,targetVersion,tag);
            return Result.success();
        } catch(Throwable error) {
            // Throwable, not Exception: an Error in a background worker
            // crashes the whole app while the user is doing something else.
            android.util.Log.e("RefighoUpdater","APK update check failed",error);
            return Result.failure();
        } finally {
            if(c!=null)c.disconnect();
        }
    }

    private JSONArray fetchReleases() throws Exception {
        // Prefer Refigho's own API host; retain GitHub as a fallback for older deployments.
        try {
            HttpURLConnection proxy = (HttpURLConnection)new URL("https://tapnfc.ir/refigho-api/api/updates/releases").openConnection();
            proxy.setConnectTimeout(12000);
            proxy.setReadTimeout(25000);
            proxy.setRequestProperty("Accept", "application/json");
            proxy.setRequestProperty("User-Agent", "Refigho-APK-Delta-Updater/1.1");
            try {
                if (proxy.getResponseCode() == 200) return new JSONArray(readText(proxy.getInputStream(), 8*1024*1024));
            } finally { proxy.disconnect(); }
        } catch (Exception proxyError) {
            android.util.Log.w("RefighoUpdater", "Refigho update API unavailable; trying GitHub", proxyError);
        }
        JSONArray all = new JSONArray();
        for (int page = 1; page <= 10; page++) {
            HttpURLConnection connection = (HttpURLConnection)new URL(RELEASES_URL + page).openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(25000);
            connection.setRequestProperty("Accept","application/vnd.github+json");
            connection.setRequestProperty("User-Agent","Refigho-APK-Delta-Updater");
            try {
                if (connection.getResponseCode() != 200) throw new IOException("GitHub releases HTTP " + connection.getResponseCode());
                JSONArray batch = new JSONArray(readText(connection.getInputStream(), 8*1024*1024));
                for (int i = 0; i < batch.length(); i++) all.put(batch.getJSONObject(i));
                if (batch.length() < 100) break;
            } finally { connection.disconnect(); }
        }
        return all;
    }

    private void showInstallNotification(Context context,File apk,String version,String tag)throws Exception{
        if (!context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE).getBoolean("notifications_enabled", true)) return;
        if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.O){
            NotificationChannel ch=new NotificationChannel(CHANNEL_ID,"به‌روزرسانی رفیقو",NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("دریافت و نصب به‌روزرسانی رسمی رفیقو");
            NotificationManager nm=context.getSystemService(NotificationManager.class);
            if(nm!=null)nm.createNotificationChannel(ch);
        }
        if(Build.VERSION.SDK_INT>=33 && ContextCompat.checkSelfPermission(context,Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
        Uri uri=FileProvider.getUriForFile(context,context.getPackageName()+".fileprovider",apk);
        Intent install=new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri,"application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_GRANT_READ_URI_PERMISSION);
        PendingIntent pending=PendingIntent.getActivity(context,8042,install,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b=new NotificationCompat.Builder(context,CHANNEL_ID)
          .setSmallIcon(com.refigho.app.R.mipmap.ic_launcher)
          .setContentTitle("به‌روزرسانی رفیقو آماده است")
          .setContentText("نسخه "+version+" آماده نصب است؛ برای ادامه لمس کن.")
          .setStyle(new NotificationCompat.BigTextStyle().bigText("بسته به‌روزرسانی بررسی و آماده شد. برای نصب نسخه "+version+" لمس کن. اطلاعات برنامه حفظ می‌شود."))
          .setContentIntent(pending).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_DEFAULT);
        NotificationManagerCompat.from(context).notify(8042,b.build());
        context.getSharedPreferences("refigho_apk_update_state",Context.MODE_PRIVATE).edit().putString("prepared_tag",tag).putString("prepared_apk",apk.getAbsolutePath()).apply();
    }

    private boolean isFileProviderPath(Context context,File file){
        try{
            String path=file.getCanonicalPath();
            String cacheRoot=new File(context.getCacheDir(),"refigho-apk-update").getCanonicalPath()+File.separator;
            String filesRoot=new File(context.getFilesDir(),"refigho-apk-update").getCanonicalPath()+File.separator;
            return path.startsWith(cacheRoot) || path.startsWith(filesRoot);
        }catch(Exception ignored){ return false; }
    }

    private void verifyTarget(Context context,File apk,JSONObject m)throws Exception{
        if(!apk.isFile() || apk.length()!=m.optLong("targetSize",-1))throw new IOException("APK size mismatch");
        if(!sha256(apk).equalsIgnoreCase(m.optString("targetSha256","")))throw new IOException("APK SHA-256 mismatch");
        PackageInfo pi=context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),0);
        if(pi==null || !context.getPackageName().equals(pi.packageName))throw new IOException("APK package mismatch");
        long code=Build.VERSION.SDK_INT>=28?pi.getLongVersionCode():pi.versionCode;
        if(code!=m.optLong("targetVersionCode",-1))throw new IOException("APK versionCode mismatch");
        if(!m.optString("targetVersion","").equals(pi.versionName))throw new IOException("APK versionName mismatch");
    }

    private JSONObject findAsset(JSONArray assets,String name)throws Exception{
        if(assets==null)return null;
        for(int i=0;i<assets.length();i++){JSONObject a=assets.getJSONObject(i);if(name.equals(a.optString("name","")))return a;}
        return null;
    }
    private void downloadWithFallback(JSONObject asset,File target,long max)throws Exception{
        String primary=asset.optString("browser_download_url","");
        String fallback=asset.optString("github_download_url","");
        try{ download(primary,target,max); }
        catch(Exception primaryError){
            if(fallback.isEmpty() || fallback.equals(primary)) throw primaryError;
            android.util.Log.w("RefighoUpdater","TapNFC update proxy failed; trying GitHub",primaryError);
            download(fallback,target,max);
        }
    }
    private void download(String source,File target,long max)throws Exception{
        File partial=new File(target.getAbsolutePath()+".part");
        Exception last=null;
        for(int attempt=1;attempt<=4;attempt++){
            String current=source;
            try{
                for(int hop=0;hop<8;hop++){
                    URL u=new URL(current);String host=u.getHost().toLowerCase(Locale.ROOT);
                    if(!"https".equalsIgnoreCase(u.getProtocol()) || !(host.equals("tapnfc.ir")||host.equals("refigho.ai.studio")||host.equals("github.com")||host.endsWith(".githubusercontent.com")))throw new IOException("Untrusted update host");
                    HttpURLConnection c=(HttpURLConnection)u.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(120000);c.setRequestProperty("User-Agent","Refigho-APK-Delta-Updater/1.1");
                    long offset=partial.isFile()?partial.length():0L;
                    if(offset>0)c.setRequestProperty("Range","bytes="+offset+"-");
                    int status=c.getResponseCode();
                    if(status==416&&partial.isFile()&&partial.length()>0){c.disconnect();if(target.exists())target.delete();if(!partial.renameTo(target))throw new IOException("Cannot finalize completed resumed asset");return;}
                    if(status>=300&&status<400){String loc=c.getHeaderField("Location");c.disconnect();if(loc==null)throw new IOException("Missing redirect");current=new URL(u,loc).toString();continue;}
                    if(status!=200&&status!=206){c.disconnect();throw new IOException("Asset download HTTP "+status);}
                    boolean append=status==206&&offset>0;
                    if(status==206&&offset>0){String range=c.getHeaderField("Content-Range");if(range==null||!range.startsWith("bytes "+offset+"-")){c.disconnect();throw new IOException("Invalid resumed asset range");}}
                    if(!append&&partial.exists()&&!partial.delete()){c.disconnect();throw new IOException("Cannot restart partial asset");}
                    long total=append?offset:0L;
                    try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(partial,append)){byte[] bytes=new byte[65536];int n;while((n=in.read(bytes))!=-1){total+=n;if(total>max)throw new IOException("Update asset exceeds size limit");out.write(bytes,0,n);}}
                    finally{c.disconnect();}
                    if(total==0)throw new IOException("Downloaded update asset is empty");
                    if(target.exists()&&!target.delete())throw new IOException("Cannot replace previous asset");
                    if(!partial.renameTo(target))throw new IOException("Cannot finalize downloaded asset");
                    return;
                }
                throw new IOException("Too many redirects");
            }catch(Exception error){last=error;if(attempt<4){try{Thread.sleep(700L*attempt);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw interrupted;}}}
        }
        throw last==null?new IOException("Asset download failed"):last;
    }

    private String sha256(File f)throws Exception{
        MessageDigest d=MessageDigest.getInstance("SHA-256");
        try(InputStream in=new FileInputStream(f)){byte[] b=new byte[65536];int n;while((n=in.read(b))!=-1)d.update(b,0,n);}
        StringBuilder s=new StringBuilder();for(byte v:d.digest())s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();
    }
    private String readText(InputStream in,int max)throws Exception{
        try(InputStream input=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[8192];int n,total=0;while((n=input.read(b))!=-1){total+=n;if(total>max)throw new IOException("Response too large");out.write(b,0,n);}return out.toString("UTF-8");}
    }
    private boolean isNewer(String a,String b){int[]x=parse(a),y=parse(b==null?"0.0.0":b);for(int i=0;i<3;i++){if(x[i]!=y[i])return x[i]>y[i];}return false;}
    private int[] parse(String v){int[]r={0,0,0};Matcher m=Pattern.compile("(\\d+)\\.(\\d+)\\.(\\d+)").matcher(v);if(m.find())for(int i=0;i<3;i++)r[i]=Integer.parseInt(m.group(i+1));return r;}
}
