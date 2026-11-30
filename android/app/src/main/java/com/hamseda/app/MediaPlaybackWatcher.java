package com.refigho.app;

import android.content.ComponentName;
import android.content.Context;
import android.media.MediaSessionManager;
import android.media.session.MediaController;
import android.media.session.PlaybackState;
import android.service.notification.NotificationListenerService;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Reads active media sessions only to avoid speaking over video playback.
 * Unknown active media apps are treated conservatively as video.
 */
public class MediaPlaybackWatcher extends NotificationListenerService {
    private static final Set<String> AUDIO_PACKAGES = new HashSet<>(Arrays.asList(
            "com.spotify.music",
            "com.google.android.apps.youtube.music",
            "com.google.android.music",
            "com.apple.android.music",
            "deezer.android.app",
            "com.soundcloud.android",
            "com.amazon.mp3",
            "com.sec.android.app.music",
            "com.miui.player",
            "org.telegram.messenger"
    ));

    public static boolean shouldDeferSmsForVideo(Context context) {
        if (context == null) return false;
        try {
            MediaSessionManager manager =
                    (MediaSessionManager) context.getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (manager == null) return false;
            ComponentName listener = new ComponentName(context, MediaPlaybackWatcher.class);
            List<MediaController> sessions = manager.getActiveSessions(listener);
            if (sessions == null || sessions.isEmpty()) return false;

            for (MediaController controller : sessions) {
                if (controller == null) continue;
                PlaybackState state = controller.getPlaybackState();
                if (state == null || state.getState() != PlaybackState.STATE_PLAYING) continue;

                String packageName = controller.getPackageName();
                if (packageName == null) return true;
                String normalized = packageName.toLowerCase(Locale.ROOT);
                if (!AUDIO_PACKAGES.contains(normalized)) {
                    // Instagram, YouTube, video players, browsers and unknown media apps
                    // must never have their video interrupted by an SMS announcement.
                    return true;
                }
            }
            return false;
        } catch (SecurityException | IllegalStateException ignored) {
            // If media-session access is unavailable, do not risk interrupting active media.
            try {
                android.media.AudioManager audio =
                        (android.media.AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                return audio != null && audio.isMusicActive();
            } catch (Exception ignoredAgain) {
                return false;
            }
        } catch (Exception ignored) {
            return false;
        }
    }
}
