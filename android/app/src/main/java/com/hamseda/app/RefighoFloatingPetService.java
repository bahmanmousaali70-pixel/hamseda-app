package com.refigho.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;

public class RefighoFloatingPetService extends Service {
    public static final String ACTION_START = "com.refigho.app.FLOATING_PET_START";
    public static final String ACTION_STOP = "com.refigho.app.FLOATING_PET_STOP";
    private static final String CHANNEL_ID = "refigho_floating_pet";
    private static volatile boolean running = false;
    private WindowManager windowManager;
    private View petView;
    private WindowManager.LayoutParams params;
    private float downX, downY;
    private int startX, startY;
    private long lastTapAt;

    public static boolean isRunning() { return running; }

    @Override public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) { stopSelf(); return START_NOT_STICKY; }
        startForeground(7318, buildNotification());
        if (!running) showPet();
        return START_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "پت شناور رفیقو", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("اعلان لازم برای اجرای پت شناور");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("پت شناور رفیقو فعاله")
                .setContentText("برای جابه‌جایی، رفیقو را لمس و بکش؛ برای بستن، از داخل برنامه خاموشش کن.")
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void showPet() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(this)) { stopSelf(); return; }
        TextView pet = new TextView(this);
        pet.setText("🤖");
        pet.setTextSize(42);
        pet.setGravity(Gravity.CENTER);
        pet.setContentDescription("پت شناور رفیقو؛ برای جابه‌جایی بکش");
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{Color.rgb(45, 212, 191), Color.rgb(37, 99, 235)});
        bg.setShape(GradientDrawable.OVAL);
        bg.setStroke(3, Color.WHITE);
        pet.setBackground(bg);
        pet.setElevation(12f);
        params = new WindowManager.LayoutParams(
                dp(76), dp(76),
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = dp(12); params.y = dp(180);
        pet.setOnTouchListener((v, event) -> {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    downX = event.getRawX(); downY = event.getRawY(); startX = params.x; startY = params.y; return true;
                case MotionEvent.ACTION_MOVE:
                    params.x = startX + (int)(event.getRawX() - downX);
                    params.y = startY + (int)(event.getRawY() - downY);
                    try { windowManager.updateViewLayout(petView, params); } catch (Exception ignored) {}
                    return true;
                case MotionEvent.ACTION_UP:
                    if (Math.abs(event.getRawX()-downX) < dp(8) && Math.abs(event.getRawY()-downY) < dp(8)) {
                        long now = System.currentTimeMillis();
                        pet.setText(now-lastTapAt < 550 ? "👋" : "😊");
                        lastTapAt = now;
                        pet.animate().scaleX(1.18f).scaleY(1.18f).setDuration(160).withEndAction(() -> pet.animate().scaleX(1f).scaleY(1f).setDuration(180).start()).start();
                    }
                    return true;
            }
            return false;
        });
        petView = pet;
        try { windowManager.addView(petView, params); running = true; }
        catch (Exception error) { petView = null; stopSelf(); }
    }

    private int dp(float value) { return (int)(value * getResources().getDisplayMetrics().density + 0.5f); }

    @Override public void onDestroy() {
        running = false;
        if (petView != null && windowManager != null) {
            try { windowManager.removeView(petView); } catch (Exception ignored) {}
            petView = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
