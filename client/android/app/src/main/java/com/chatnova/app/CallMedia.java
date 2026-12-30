package com.chatnova.app;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.app.NotificationChannel;
import android.media.AudioManager;
import android.media.AudioDeviceInfo;
import android.os.Build;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

@CapacitorPlugin(name = "CallMedia", permissions = {
    @Permission(alias = "camera", strings = {Manifest.permission.CAMERA}),
    @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO})
})
public class CallMedia extends Plugin {
    private final String[] devices = {"camera", "microphone"};
    private boolean requesting;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("media-access", Context.MODE_PRIVATE);
    }

    private boolean granted(String device) {
        String name = device.equals("camera") ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO;
        return ContextCompat.checkSelfPermission(getContext(), name) == PackageManager.PERMISSION_GRANTED;
    }

    // A settings change takes precedence over a previous denial. These flags belong
    // to the installation and survive a logout, just like Android's permissions.
    private JSObject access(PluginCall call, boolean answered) {
        JSObject result = new JSObject();
        SharedPreferences prefs = preferences();
        SharedPreferences.Editor changes = prefs.edit();
        for (String device : devices) {
            if (!call.getBoolean(device, false)) continue;
            if (granted(device)) {
                changes.remove(device);
                result.put(device, "granted");
            } else if (answered || prefs.getBoolean(device, false)) {
                changes.putBoolean(device, true);
                result.put(device, "denied");
            } else {
                result.put(device, "prompt");
            }
        }
        changes.apply();
        return result;
    }

    @PluginMethod
    public void inspect(PluginCall call) {
        call.resolve(access(call, false));
    }

    @PluginMethod
    public synchronized void authorize(PluginCall call) {
        if (requesting) {
            call.reject("A permission request is already open.");
            return;
        }
        JSObject state = access(call, false);
        List<String> pending = new ArrayList<>();
        for (String device : devices) {
            if ("denied".equals(state.optString(device))) {
                call.resolve(state);
                return;
            }
            if ("prompt".equals(state.optString(device))) pending.add(device);
        }
        if (pending.isEmpty()) {
            call.resolve(state);
            return;
        }
        requesting = true;
        requestPermissionForAliases(pending.toArray(new String[0]), call, "answered");
    }

    @PermissionCallback
    private synchronized void answered(PluginCall call) {
        requesting = false;
        call.resolve(access(call, true));
    }

    @PluginMethod
    public void settings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getContext().getPackageName(), null));
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException unavailable) {
            call.reject("Open Settings, then Apps, ChatNOVA, Permissions.");
        }
    }

    @PluginMethod
    public void navigation(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.view.Window window = getActivity().getWindow();
            androidx.core.view.WindowInsetsControllerCompat controller =
                androidx.core.view.WindowCompat.getInsetsController(window, window.getDecorView());
            int bars = androidx.core.view.WindowInsetsCompat.Type.navigationBars();
            if (call.getBoolean("hidden", false)) {
                controller.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(bars);
            } else {
                controller.show(bars);
                controller.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_DEFAULT);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void ringIncoming(PluginCall call) {
        HashMap<String, String> data = new HashMap<>();
        for (String field : new String[]{"account", "callId", "media", "expiresAt"}) {
            data.put(field, call.getString(field));
        }
        CallAlerts.show(getContext(), data, System.currentTimeMillis(), 30);
        call.resolve();
    }

    @PluginMethod
    public void callSettings(PluginCall call) {
        JSObject result = new JSObject().put("allowed", CallAlerts.fullScreen(getContext()));
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        result.put("enabled", manager.areNotificationsEnabled());
        if (Build.VERSION.SDK_INT >= 26) {
            for (String id : new String[]{"calls", "messages"}) {
                NotificationChannel channel = manager.getNotificationChannel("calls".equals(id) ? AlertChannels.callChannel(getContext()) : id);
                if (channel == null) continue;
                boolean silent = channel.getImportance() < NotificationManager.IMPORTANCE_DEFAULT ||
                    channel.getSound() == null;
                result.put(id, channel.getImportance() == NotificationManager.IMPORTANCE_NONE ?
                    "blocked" : silent ? "silent" : "on");
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void channelSettings(PluginCall call) {
        String id = call.getString("channel");
        if (!("calls".equals(id) || "messages".equals(id))) {
            call.reject("Unknown channel.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
                    .putExtra(Settings.EXTRA_CHANNEL_ID, "calls".equals(id) ? AlertChannels.callChannel(getContext()) : id));
                call.resolve();
                return;
            } catch (RuntimeException unavailable) {
                // Fall back to the app details screen on custom Android builds.
            }
        }
        settings(call);
    }

    @PluginMethod
    public void fullScreenSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < 34) { call.resolve(); return; }
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                Uri.fromParts("package", getContext().getPackageName(), null)));
            call.resolve();
        } catch (RuntimeException error) { call.reject("Open special app access for full-screen alerts in Android settings."); }
    }

    @PluginMethod
    public void incoming(PluginCall call) {
        if (getContext().getSystemService(KeyguardManager.class).isKeyguardLocked()) {
            call.resolve(new JSObject());
            return;
        }
        call.resolve(CallAlerts.read(getContext()));
    }

    @PluginMethod
    public void finishIncoming(PluginCall call) {
        CallAlerts.end(getContext(), call.getString("id"));
        call.resolve();
    }

    @PluginMethod
    public void clearRinging(PluginCall call) {
        CallAlerts.clear(getContext());
        call.resolve();
    }

    private AudioManager audio;
    private int oldMode;
    private int oldVolumeStream;
    private boolean oldSpeaker;
    private boolean speaker;

    private boolean headset(int type) {
        return type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
            type == AudioDeviceInfo.TYPE_WIRED_HEADSET || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
            type == AudioDeviceInfo.TYPE_USB_HEADSET || type == AudioDeviceInfo.TYPE_HEARING_AID;
    }

    @SuppressWarnings("deprecation")
    private synchronized boolean route(boolean on, boolean initial) {
        if (audio == null) {
            audio = getContext().getSystemService(AudioManager.class);
            oldMode = audio.getMode();
            oldSpeaker = audio.isSpeakerphoneOn();
            audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
            MainActivity activity = (MainActivity) getActivity();
            oldVolumeStream = activity.getVolumeControlStream();
            activity.runOnUiThread(() -> activity.setVolumeControlStream(AudioManager.STREAM_VOICE_CALL));
        }
        if (Build.VERSION.SDK_INT >= 31) {
            AudioDeviceInfo external = null, loud = null, ear = null;
            for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                if (headset(device.getType())) external = device;
                if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) loud = device;
                if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) ear = device;
            }
            AudioDeviceInfo current = audio.getCommunicationDevice();
            if (current != null && headset(current.getType())) external = current;
            // A paired Bluetooth device can be listed even when it is not
            // the selected route. Never take the microphone from an idle headset.
            if (initial) {
                if (current != null && headset(current.getType())) {
                    speaker = false;
                    return true;
                }
                external = null;
            }
            AudioDeviceInfo target = on ? loud : external != null ? external : ear;
            if (target == null && initial) { target = loud; on = true; }
            if (target == null || !audio.setCommunicationDevice(target)) return false;
        } else {
            if (initial && (audio.isBluetoothScoOn() || audio.isWiredHeadsetOn())) on = false;
            audio.setSpeakerphoneOn(on);
            if (audio.isSpeakerphoneOn() != on) return false;
        }
        speaker = on;
        return true;
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        try {
            if (route(call.getBoolean("on", false), call.getBoolean("initial", false))) {
                call.resolve(new JSObject().put("on", speaker));
            } else call.reject("Requested audio output unavailable.");
        } catch (RuntimeException error) { call.reject("Could not switch call audio."); }
    }

    @SuppressWarnings("deprecation")
    private synchronized void restoreAudio() {
        if (audio == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice();
            else audio.setSpeakerphoneOn(oldSpeaker);
        } catch (RuntimeException ignored) { }
        try { audio.setMode(oldMode); } catch (RuntimeException ignored) { }
        if (getActivity() != null) {
            android.app.Activity activity = getActivity();
            int previous = oldVolumeStream;
            activity.runOnUiThread(() -> activity.setVolumeControlStream(previous));
        }
        audio = null;
    }

    @PluginMethod
    public void resetAudio(PluginCall call) {
        restoreAudio();
        call.resolve();
    }

    @Override protected void handleOnDestroy() {
        restoreAudio();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void video(PluginCall call) {
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            result.put("supported", activity.setVideoCall(call.getBoolean("active", false)));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void minimize(PluginCall call) {
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            if (activity.minimizeVideo()) call.resolve();
            else call.reject("Picture-in-picture is unavailable.");
        });
    }
}
