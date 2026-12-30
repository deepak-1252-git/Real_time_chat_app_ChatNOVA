package com.chatnova.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import java.util.Map;
import java.util.regex.Pattern;

// No caller identity, SDP, ICE or auth credentials in the notification or intent.
// The action is only a short-lived hint until a fresh authenticated socket
// supplies the same ID for the same user.
final class CallAlerts {
    static final int ALERT = 24014;
    static final Pattern UUID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");
    private static final Handler main = new Handler(Looper.getMainLooper());

    private static SharedPreferences store(Context ctx) {
        return ctx.getSharedPreferences("incoming_v1", Context.MODE_PRIVATE);
    }

    static boolean fullScreen(Context ctx) {
        return Build.VERSION.SDK_INT < 34 || ctx.getSystemService(NotificationManager.class).canUseFullScreenIntent();
    }

    private static boolean owns(Context ctx, String account) {
        if (account == null || !account.matches("[0-9a-f]{24}")) return false;
        try {
            String origin = CapConfig.loadDefault(ctx).getPluginConfiguration("NativeSession").getString("origin", "");
            return !origin.isEmpty() && account.equals(new RefreshVault(ctx, origin).cacheOwner());
        } catch (Exception unavailable) { return false; }
    }

    private static PendingIntent action(Context ctx, String id, String choice) {
        Intent intent = new Intent(ctx, IncomingCallActivity.class)
            .setData(Uri.parse("chatnova-internal://incoming/" + id + "/" + choice))
            .putExtra("id", id).putExtra("action", choice)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static SharedPreferences.Editor prune(SharedPreferences prefs, long now) {
        SharedPreferences.Editor edit = prefs.edit();
        for (String key : prefs.getAll().keySet()) {
            if (key.startsWith("done:") && prefs.getLong(key, 0) <= now) edit.remove(key);
        }
        return edit;
    }

    static synchronized boolean ringing(Context ctx, String id) {
        SharedPreferences prefs = store(ctx);
        return id != null && id.equals(prefs.getString("id", null)) && "show".equals(prefs.getString("choice", ""));
    }

    static synchronized void end(Context ctx, String id) {
        if (id == null || !UUID.matcher(id).matches()) return;
        SharedPreferences prefs = store(ctx);
        // A cancellation may arrive before the delayed invitation.
        long now = System.currentTimeMillis();
        SharedPreferences.Editor edit = prune(prefs, now).putLong("done:" + id, now + 60000);
        if (id.equals(prefs.getString("id", null))) {
            edit.remove("id").remove("account").remove("until").remove("choice").remove("media");
            ctx.getSystemService(NotificationManager.class).cancel(ALERT);
        }
        edit.apply();
    }

    static synchronized void clear(Context ctx) {
        ctx.getSystemService(NotificationManager.class).cancel(ALERT);
        store(ctx).edit().clear().apply();
    }

    static synchronized JSObject read(Context ctx) {
        SharedPreferences prefs = store(ctx);
        String id = prefs.getString("id", null);
        String account = prefs.getString("account", null);
        long until = prefs.getLong("until", 0);
        if (id == null) return new JSObject();
        if (until <= System.currentTimeMillis() || !owns(ctx, account)) {
            end(ctx, id);
            return new JSObject();
        }
        return new JSObject().put("id", id).put("account", account).put("expiresAt", until)
            .put("choice", prefs.getString("choice", "show")).put("media", prefs.getString("media", "audio"));
    }

    static synchronized boolean choose(Context ctx, String id, String choice) {
        if (!("accept".equals(choice) || "decline".equals(choice)) || id == null) return false;
        JSObject current = read(ctx);
        if (!id.equals(current.optString("id")) || !"show".equals(current.optString("choice"))) return false;
        if (!store(ctx).edit().putString("choice", choice).commit()) return false;
        ctx.getSystemService(NotificationManager.class).cancel(ALERT);
        return true;
    }

    // Repeat only incoming calls. The existing Calls channel still owns sound
    // and importance. Answer, decline, remote cancellation and timeout all stop it.
    private static Notification ringingNotice(NotificationCompat.Builder builder) {
        Notification result = builder.build();
        result.flags |= Notification.FLAG_INSISTENT;
        return result;
    }

    @SuppressLint("MissingPermission")
    static synchronized void show(Context ctx, Map<String, String> data, long sent, int ttl) {
        String id = data.get("callId"), account = data.get("account"), media = data.get("media");
        if (!BuildConfig.FIREBASE_CONFIGURED || id == null || !UUID.matcher(id).matches() ||
            !("audio".equals(media) || "video".equals(media)) || !owns(ctx, account)) return;
        long deadline;
        try { deadline = Long.parseLong(data.get("expiresAt")); }
        catch (NumberFormatException invalid) { return; }
        long now = System.currentTimeMillis();
        long until = Math.min(deadline, Math.min(sent + Math.min(30, ttl) * 1000L, now + 30000));
        if (sent <= 0 || until <= now) return;
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        String channel = "calls";
        if (Build.VERSION.SDK_INT >= 26) {
            AlertChannels.install(ctx);
            channel = AlertChannels.callChannel(ctx);
            if (manager.getNotificationChannel(channel).getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        }
        SharedPreferences prefs = store(ctx);
        if (prefs.getLong("done:" + id, 0) >= now || id.equals(prefs.getString("id", null)) ||
            prefs.getLong("until", 0) > until) return;
        prune(prefs, now).putString("id", id).putString("account", account).putString("media", media)
            .putLong("until", until).putString("choice", "show").apply();
        String label = "video".equals(media) ? "Incoming video call" : "Incoming voice call";
        PendingIntent screen = action(ctx, id, "show");
        Person caller = new Person.Builder().setName("ChatNOVA").setImportant(true).build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.nova).setColor(0xff087d61).setContentTitle("ChatNOVA").setContentText(label)
            .setContentIntent(screen).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true).setOnlyAlertOnce(false).setTimeoutAfter(until - now)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, action(ctx, id, "decline"),
                action(ctx, id, "accept")).setIsVideo("video".equals(media)));
        if (Build.VERSION.SDK_INT < 26) builder.setSound(Settings.System.DEFAULT_RINGTONE_URI);
        if (fullScreen(ctx)) builder.setFullScreenIntent(screen, true);
        try { manager.notify(ALERT, ringingNotice(builder)); }
        catch (SecurityException denied) {
            try { manager.notify(ALERT, ringingNotice(builder.setFullScreenIntent(null, false))); }
            catch (SecurityException unavailable) { end(ctx, id); return; }
        }
        Context app = ctx.getApplicationContext();
        main.postDelayed(() -> end(app, id), Math.max(1, until - System.currentTimeMillis()));
    }

    private CallAlerts() {}
}
