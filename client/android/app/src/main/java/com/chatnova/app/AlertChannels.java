package com.chatnova.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.provider.Settings;

@androidx.annotation.RequiresApi(26)
final class AlertChannels {
    static void install(Context app) {
        NotificationManager manager = app.getSystemService(NotificationManager.class);
        String raw = "android.resource://" + app.getPackageName() + "/raw/";
        create(manager, "messages", "Messages", NotificationManager.IMPORTANCE_DEFAULT,
            Settings.System.DEFAULT_NOTIFICATION_URI, 0, 130);
        create(manager, "requests", "Requests", NotificationManager.IMPORTANCE_DEFAULT,
            Uri.parse(raw + "request_chime"), 0, 75, 100, 75);
        // Android keeps the old channel's importance across upgrades. Preserve
        // an explicit opt-out instead of re-enabling a blocked channel.
        NotificationChannel old = manager.getNotificationChannel("activity");
        int importance = old != null && old.getImportance() == NotificationManager.IMPORTANCE_NONE
            ? NotificationManager.IMPORTANCE_NONE : NotificationManager.IMPORTANCE_DEFAULT;
        create(manager, "activity_v2", "Activity", importance,
            Settings.System.DEFAULT_NOTIFICATION_URI, 0, 100);
        // Channel sounds are immutable. Leave a customized or silenced
        // legacy channel alone and migrate only the bundled chime.
        String calls = callChannel(app);
        NotificationChannel previous = manager.getNotificationChannel("calls");
        int level = previous == null ? NotificationManager.IMPORTANCE_HIGH : previous.getImportance();
        create(manager, calls, "Calls", level, Settings.System.DEFAULT_RINGTONE_URI, 0, 220, 150, 220);
    }

    static String callChannel(Context app) {
        NotificationManager manager = app.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel("calls_v2") != null) return "calls_v2";
        NotificationChannel old = manager.getNotificationChannel("calls");
        Uri chime = Uri.parse("android.resource://" + app.getPackageName() + "/raw/call_chime");
        if (old != null && (!chime.equals(old.getSound()) ||
            old.getImportance() < NotificationManager.IMPORTANCE_DEFAULT)) return "calls";
        return "calls_v2";
    }

    private static void create(NotificationManager manager, String id, String label, int importance,
                               Uri sound, long... pattern) {
        if (manager.getNotificationChannel(id) != null) return;
        NotificationChannel channel = new NotificationChannel(id, label, importance);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setSound(sound, new AudioAttributes.Builder()
            .setUsage(id.startsWith("calls") ? AudioAttributes.USAGE_NOTIFICATION_RINGTONE
                : AudioAttributes.USAGE_NOTIFICATION).build());
        if (pattern.length > 0) channel.setVibrationPattern(pattern);
        channel.enableVibration(pattern.length > 0);
        manager.createNotificationChannel(channel);
    }
}
