package com.chatnova.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "AppUpdates")
public final class AppUpdates extends Plugin {
    private static final String RELEASES =
        "https://github.com/deepak-1252-git/Real_time_chat_app_ChatNOVA/releases/download/v";
    private static final AtomicBoolean busy = new AtomicBoolean();
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();

    private boolean allowed() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod public void status(PluginCall call) {
        try {
            PackageInfo app = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            call.resolve(new JSObject().put("allowed", allowed()).put("debug", BuildConfig.DEBUG)
                .put("upgraded", app.lastUpdateTime > app.firstInstallTime));
        } catch (Exception unavailable) {
            call.reject("Update settings are unavailable.");
        }
    }

    private void launch(PluginCall call, Intent intent) {
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(intent);
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Android could not open this screen.");
            }
        });
    }

    @PluginMethod public void sources(PluginCall call) {
        if (Build.VERSION.SDK_INT < 26 || allowed()) {
            call.resolve();
            return;
        }
        launch(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.fromParts("package", getContext().getPackageName(), null)));
    }

    // A version label can select an asset in this repository only.
    private static String asset(String name) {
        if (!name.matches("\\d{1,6}\\.\\d{1,6}(?:\\.\\d{1,6})?")) throw new IllegalArgumentException();
        return RELEASES + name + "/app-release.apk";
    }

    @PluginMethod public void browser(PluginCall call) {
        try {
            launch(call, new Intent(Intent.ACTION_VIEW, Uri.parse(asset(call.getString("versionName", ""))))
                .addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (RuntimeException invalid) {
            call.reject("Invalid release link.");
        }
    }

    private HttpsURLConnection open(String name) throws IOException {
        URL url = new URL(asset(name));
        for (int hop = 0; hop < 5; hop++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null || url.getPort() != -1 ||
                !(host.equals("github.com") || host.equals("release-assets.githubusercontent.com") ||
                  host.equals("objects.githubusercontent.com"))) throw new IOException();
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            try {
                int status = connection.getResponseCode();
                if (status == 200) return connection;
                String target = connection.getHeaderField("Location");
                if (status < 300 || status >= 400 || target == null) throw new IOException();
                url = new URL(url, target);
            } catch (IOException error) {
                connection.disconnect();
                throw error;
            }
            connection.disconnect();
        }
        throw new IOException();
    }

    private void download(File file, String name, int size, String sha) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        HttpsURLConnection connection = open(name);
        try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
            int count = 0, previous = -1;
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1;) {
                count += n;
                if (count > size) throw new IOException();
                out.write(buffer, 0, n);
                digest.update(buffer, 0, n);
                int percent = (int) (100L * count / size);
                if (percent != previous) {
                    notifyListeners("progress", new JSObject().put("percent", percent));
                    previous = percent;
                }
            }
            if (count != size) throw new IOException();
        } finally {
            connection.disconnect();
        }
        StringBuilder actual = new StringBuilder();
        for (byte b : digest.digest()) actual.append(Integer.toHexString(256 + (b & 255)).substring(1));
        if (!sha.equalsIgnoreCase(actual.toString())) throw new SecurityException();
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.signingInfo.getApkContentsSigners() : info.signatures;
    }

    @SuppressWarnings("deprecation")
    private void verifyArchive(File file, int code, String name) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo current = pm.getPackageInfo(getContext().getPackageName(), flags);
        PackageInfo next = pm.getPackageArchiveInfo(file.getAbsolutePath(), flags);
        if (next == null || !current.packageName.equals(next.packageName) || !name.equals(next.versionName) ||
            (Build.VERSION.SDK_INT >= 28 ? next.getLongVersionCode() : next.versionCode) != code ||
            signers(current).length != 1 || !Arrays.equals(signers(current), signers(next))) throw new SecurityException();
    }

    @PluginMethod public void install(PluginCall call) {
        int code = call.getInt("latestVersionCode", 0);
        int size = call.getInt("sizeBytes", 0);
        String name = call.getString("versionName", "");
        String sha = call.getString("sha256", "");
        if (code <= BuildConfig.VERSION_CODE || size <= 0 || size > 256 * 1024 * 1024 ||
            !sha.matches("[a-fA-F0-9]{64}") || !allowed() || !busy.compareAndSet(false, true)) {
            call.reject("Cannot start this update.");
            return;
        }
        worker.execute(() -> {
            File dir = new File(getContext().getCacheDir(), "updates");
            File partial = new File(dir, "pending.apk");
            try {
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
                download(partial, name, size, sha);
                verifyArchive(partial, code, name);
                File apk = new File(dir, "ChatNOVA.apk");
                if (!partial.renameTo(apk)) throw new IOException();
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                launch(call, new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (SecurityException invalid) {
                call.reject("The file or signing certificate does not match.", "VERIFICATION");
            } catch (Exception error) {
                call.reject("Could not download this update.");
            } finally {
                partial.delete();
                busy.set(false);
            }
        });
    }
}
