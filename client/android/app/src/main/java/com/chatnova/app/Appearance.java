package com.chatnova.app;

import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Appearance")
public final class Appearance extends Plugin {
    @PluginMethod
    public void setBarColor(PluginCall call) {
        String hex = call.getString("color", "");
        if (!hex.matches("#[A-Fa-f0-9]{6}")) {
            call.reject("Invalid bar color");
            return;
        }
        int color = Color.parseColor(hex);
        getActivity().runOnUiThread(() -> {
            applyColor(getActivity().getWindow(), color);
            call.resolve();
        });
    }

    @SuppressWarnings("deprecation")
    private void applyColor(Window window, int color) {
        // Older WebViews receive native padding. The padding needs the same surface as the app.
        window.getDecorView().setBackgroundColor(color);
        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(Color.TRANSPARENT);
            // Android 7 only supports light navigation icons.
            window.setNavigationBarColor(Build.VERSION.SDK_INT < 26 ? Color.BLACK : color);
        }
        if (Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);
    }
}
