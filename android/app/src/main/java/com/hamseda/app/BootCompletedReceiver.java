package com.refigho.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

public class BootCompletedReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }

        try {
            ScheduleAlarmHelper.rescheduleAll(context);
        } catch (Throwable ignored) {
        }
        // On Android 12+ (targetSdk 36), starting a dataSync foreground service from BOOT_COMPLETED
        // or MY_PACKAGE_REPLACED throws ForegroundServiceStartNotAllowedException.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            try {
                SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
                if (prefs.getBoolean("keep_alive_enabled", false)) {
                    KeepAliveForegroundService.startSafely(context);
                }
            } catch (Throwable ignored) {
            }
        }
    }
}
