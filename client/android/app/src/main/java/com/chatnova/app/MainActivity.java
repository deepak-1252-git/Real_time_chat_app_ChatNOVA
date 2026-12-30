package com.chatnova.app;

import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.View;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean videoCall;
    private boolean automaticPip;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        if (BuildConfig.FIREBASE_CONFIGURED && Build.VERSION.SDK_INT >= 26) AlertChannels.install(this);
        registerPlugin(NativeSession.class);
        registerPlugin(Appearance.class);
        registerPlugin(CallMedia.class);
        registerPlugin(SharedMedia.class);
        registerPlugin(AppUpdates.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        if (bridge != null) bridge.triggerWindowJSEvent("chatnova-call-visit");
    }

    private boolean canUsePip() {
        return Build.VERSION.SDK_INT >= 26 && getPackageManager()
            .hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    @androidx.annotation.RequiresApi(26)
    private PictureInPictureParams params() {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(3, 4));
        if (Build.VERSION.SDK_INT >= 31) builder.setAutoEnterEnabled(videoCall);
        return builder.build();
    }

    boolean setVideoCall(boolean active) {
        videoCall = active;
        automaticPip = false;
        if (!canUsePip()) return false;
        try {
            setPictureInPictureParams(params());
            automaticPip = active && Build.VERSION.SDK_INT >= 31;
        } catch (IllegalStateException | IllegalArgumentException | SecurityException ignored) {
            // Some manufacturers disable PiP at runtime.
        }
        if (!active && isInPictureInPictureMode()) {
            // Keep the inbox out of the floating window on remote hang-up.
            bridge.getWebView().setVisibility(View.INVISIBLE);
            moveTaskToBack(true);
        }
        return true;
    }

    boolean minimizeVideo() {
        if (!videoCall || !canUsePip() || isFinishing()) return false;
        try {
            return isInPictureInPictureMode() || enterPictureInPictureMode(params());
        } catch (IllegalStateException | IllegalArgumentException | SecurityException disabled) {
            return false;
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!automaticPip && videoCall) minimizeVideo();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean active, Configuration configuration) {
        super.onPictureInPictureModeChanged(active, configuration);
        if (bridge == null) return;
        if (!active) bridge.getWebView().setVisibility(View.VISIBLE);
        bridge.triggerWindowJSEvent(active ? "chatnova-pip-enter" : "chatnova-pip-exit");
    }

    @Override
    public void onStop() {
        if (videoCall && canUsePip() && isInPictureInPictureMode() && !isChangingConfigurations()) {
            bridge.triggerWindowJSEvent("chatnova-pip-dismiss");
        }
        super.onStop();
    }
}
