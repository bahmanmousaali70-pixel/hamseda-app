package com.refigho.app;

import android.content.Context;
import android.media.AudioManager;

/**
 * Defers SMS announcement while media is playing, using only the coarse
 * AudioManager signal. No notification-listener access is requested.
 */
public class MediaPlaybackWatcher {
    public static boolean shouldDeferSmsForVideo(Context context) {
        if (context == null) return false;
        try {
            AudioManager audio =
                    (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            return audio != null && audio.isMusicActive();
        } catch (Exception ignored) {
            return false;
        }
    }
}
