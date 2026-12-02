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
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class GithubUpdateWorker extends Worker {
    private static final String CHANNEL_ID = "refigho_apk_updates";
    private static final String RELEASES_URL = "https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app/releases?per_page=30";
    private static final long MAX_APK_BYTES = 512L * 1024L * 1024L;

    public GithubUpdateWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

    @NonNull @Override public Result doWork() {
        HttpURLConnection c = null;
        File work = null;
        try {
            Context context = getApplicationContext();
            c = (HttpURLConnection)new URL(RELEASES_URL).openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(25000);
            c.setRequestProperty("Accept","application/vnd.github+json");
            c.setRequestProperty("User-Agent","Refigho-APK-Delta-Updater");
            if(c.getResponseCode()!=200) return Result.retry();
            JSONArray releases = new JSONArray(readText(c.getInputStream(), 8*1024*1024));
            JSONObject selected = null;
            for(int i=0;i<releases.length();i++){
                JSONObject r=releases.getJSONObject(i);
                String tag=r.optString("tag_name","");
                if(r.optBoolean("prerelease",false) && tag.startsWith("dev-v") && !r.optBoolean("draft",false)){ selected=r; break; }
            }
            if(selected==null) return Result.success();
            String tag=selected.optString("tag_name","");
            String targetVersion=tag.substring("dev-v".length());
            String installedVersion=context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionName;
            if(!isNewer(targetVersion,installedVersion)) return Result.success();

            JSONArray assets=selected.optJSONArray("assets");
            JSONObject manifestAsset=findAsset(assets,"update-manifest.json");
            JSONObject fullAsset=findAsset(assets,"refigho.apk");
            if(manifestAsset==null || fullAsset==null) return Result.success();
            work=new File(context.getCacheDir(),"apk-update-"+System.currentTimeMillis());
            if(!work.mkdirs()) throw new IOException("Cannot create update cache");
            File manifestFile=new File(work,"update-manifest.json");
            download(manifestAsset.optString("browser_download_url",""),manifestFile,2*1024*1024);
            JSONObject manifest=new JSONObject(readText(new FileInputStream(manifestFile),2*1024*1024));
            if(!"refigho-apk-delta-v1".equals(manifest.optString("format","")) ||
               !context.getPackageName().equals(manifest.optString("packageName","")) ||
               !targetVersion.equals(manifest.optString("targetVersion",""))) throw new IOException("Invalid update manifest");

            android.content.SharedPreferences updatePrefs=context.getSharedPreferences("refigho_apk_update_state",Context.MODE_PRIVATE);
            String preparedPath=updatePrefs.getString("prepared_apk","");
            if(tag.equals(updatePrefs.getString("prepared_tag","")) && !preparedPath.isEmpty()){
                File prepared=new File(preparedPath);
                if(prepared.isFile()){
                    try{ verifyTarget(context,prepared,manifest); showInstallNotification(context,prepared,targetVersion,tag); return Result.success(); }
                    catch(Exception stale){ android.util.Log.w("RefighoUpdater","Previously prepared APK is no longer valid",stale); }
                }
            }

            File readyApk=null;
            String mode=manifest.optString("mode","full");
            if("bsdiff".equals(mode)){
                try {
                    File base=new File(context.getPackageManager().getApplicationInfo(context.getPackageName(),0).sourceDir);
                    if(!sha256(base).equalsIgnoreCase(manifest.optString("baseSha256",""))) throw new IOException("Installed base APK hash mismatch");
                    JSONObject patchAsset=findAsset(assets,manifest.optString("patchAsset","refigho.apk.patch"));
                    if(patchAsset==null) throw new IOException("Patch asset missing");
                    File patch=new File(work,"update.patch");
                    download(patchAsset.optString("browser_download_url",""),patch,MAX_APK_BYTES);
                    if(!sha256(patch).equalsIgnoreCase(manifest.optString("patchSha256",""))) throw new IOException("Patch hash mismatch");
                    File reconstructed=new File(work,"refigho-reconstructed.apk");
                    ApkDeltaPatcher.apply(base,patch,reconstructed);
                    verifyTarget(context,reconstructed,manifest);
                    readyApk=reconstructed;
                } catch(Exception patchError) {
                    android.util.Log.w("RefighoUpdater","Delta update failed; falling back to full APK",patchError);
                }
            }
            if(readyApk==null){
                File full=new File(work,"refigho-full.apk");
                download(fullAsset.optString("browser_download_url",""),full,MAX_APK_BYTES);
                verifyTarget(context,full,manifest);
                readyApk=full;
            }
            showInstallNotification(context,readyApk,targetVersion,tag);
            return Result.success();
        } catch(Throwable error) {
            android.util.Log.e("RefighoUpdater","APK update check failed",error);
            return Result.retry();
        } finally {
            if(c!=null)c.disconnect();
        }
    }

    private void showInstallNotification(Context context,File apk,String version,String tag)throws Exception{
        if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.O){
            NotificationChannel ch=new NotificationChannel(CHANNEL_ID,"به‌روزرسانی رفیقو",NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("دریافت و نصب به‌روزرسانی رسمی رفیقو");
            NotificationManager nm=context.getSystemService(NotificationManager.class);
            if(nm!=null)nm.createNotificationChannel(ch);
        }

        android.content.SharedPreferences state=context.getSharedPreferences("refigho_apk_update_state",Context.MODE_PRIVATE);
        state.edit()
            .putString("prepared_tag",tag)
            .putString("prepared_apk",apk.getAbsolutePath())
            .putString("pending_install_tag",tag)
            .apply();

        Uri uri=FileProvider.getUriForFile(context,context.getPackageName()+".fileprovider",apk);
        Intent install=new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri,"application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_GRANT_READ_URI_PERMISSION);

        boolean canRequestInstalls = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || context.getPackageManager().canRequestPackageInstalls();
        boolean alreadyAutoPrompted = tag.equals(state.getString("auto_prompted_tag",""));

        // If Refigho is visible, install permission is granted, and we haven't already auto-launched
        // this version's installer in this cycle, open Android's installer directly once.
        if(MainActivity.isInForeground() && canRequestInstalls && !alreadyAutoPrompted){
            try{
                state.edit().putString("auto_prompted_tag",tag).apply();
                context.startActivity(install);
                NotificationManagerCompat.from(context).cancel(8042);
                announceUpdateReadyOnce(context,tag);
                return;
            }catch(Throwable launchError){
                android.util.Log.w("RefighoUpdater","Could not open installer from foreground; falling back to notification",launchError);
            }
        }

        boolean canNotify = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context,Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED;
        if (canNotify) {
            try {
                PendingIntent pending=PendingIntent.getActivity(context,8042,install,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                NotificationCompat.Builder b=new NotificationCompat.Builder(context,CHANNEL_ID)
                  .setSmallIcon(com.refigho.app.R.mipmap.ic_launcher)
                  .setContentTitle("به‌روزرسانی رفیقو آماده است")
                  .setContentText("نسخه "+version+" آماده نصب است؛ برای ادامه لمس کن.")
                  .setStyle(new NotificationCompat.BigTextStyle().bigText("بسته به‌روزرسانی بررسی و آماده شد. برای نصب نسخه "+version+" لمس کن. اطلاعات برنامه حفظ می‌شود."))
                  .setContentIntent(pending).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_DEFAULT);
                NotificationManagerCompat.from(context).notify(8042,b.build());
            } catch (Throwable notifyError) {
                android.util.Log.w("RefighoUpdater","Could not post update notification",notifyError);
            }
        } else {
            android.util.Log.w("RefighoUpdater","Notification permission is not granted; update is ready but no notification can be shown");
        }
        announceUpdateReadyOnce(context,tag);
    }

    private void announceUpdateReadyOnce(Context context,String tag) {
        android.content.SharedPreferences state=context.getSharedPreferences("refigho_apk_update_state",Context.MODE_PRIVATE);
        if(tag.equals(state.getString("spoken_ready_tag",""))) return;
        android.content.SharedPreferences voicePrefs=context.getSharedPreferences("rmz_native_prefs",Context.MODE_PRIVATE);
        boolean isMale="male".equals(voicePrefs.getString("default_voice_gender","female"));
        String voiceName=voicePrefs.getString("default_voice_name",isMale?"Charon":"Kore");
        if(voiceName==null || voiceName.trim().isEmpty()) voiceName=isMale?"Charon":"Kore";
        try {
            // Update announcements are not private SMS: use the user's selected voice
            // through the normal online-first speech path, with the service's offline fallback.
            CallAnnouncerService.announce(
                context.getApplicationContext(),
                "به‌روزرسانی رفیقو",
                "رفیق، بسته به‌روزرسانی آماده است؛ صفحه نصب اندروید را تأیید کن.",
                voiceName,
                isMale,
                1,
                false
            );
            state.edit().putString("spoken_ready_tag",tag).apply();
        } catch(Exception error) {
            android.util.Log.w("RefighoUpdater","Could not announce update readiness",error);
        }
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
    private void download(String source,File target,long max)throws Exception{
        String current=source;
        for(int hop=0;hop<8;hop++){
            URL u=new URL(current);String host=u.getHost().toLowerCase(Locale.ROOT);
            if(!"https".equalsIgnoreCase(u.getProtocol()) || !(host.equals("github.com")||host.endsWith(".githubusercontent.com")))throw new IOException("Untrusted update host");
            HttpURLConnection c=(HttpURLConnection)u.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(120000);c.setRequestProperty("User-Agent","Refigho-APK-Delta-Updater");
            int status=c.getResponseCode();
            if(status>=300&&status<400){String loc=c.getHeaderField("Location");c.disconnect();if(loc==null)throw new IOException("Missing redirect");current=new URL(u,loc).toString();continue;}
            if(status!=200){c.disconnect();throw new IOException("Asset download HTTP "+status);}
            long total=0;
            try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(target)){byte[] b=new byte[65536];int n;while((n=in.read(b))!=-1){total+=n;if(total>max)throw new IOException("Update asset exceeds size limit");out.write(b,0,n);}}
            finally{c.disconnect();}
            if(total==0)throw new IOException("Downloaded update asset is empty");
            return;
        }
        throw new IOException("Too many redirects");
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
