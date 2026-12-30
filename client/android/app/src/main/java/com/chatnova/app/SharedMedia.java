package com.chatnova.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "SharedMedia")
public class SharedMedia extends Plugin {
    private static final int LIMIT = 10_000_000;
    private volatile Uri pending;

    // BridgeActivity delivers both the launch intent and subsequent shares here.
    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction()) ||
            intent.getType() == null || !intent.getType().startsWith("image/")) return;
        try {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() == 1)
                uri = intent.getClipData().getItemAt(0).getUri();
            if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null ||
                (intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) return;
            android.content.pm.ProviderInfo provider = getContext().getPackageManager()
                .resolveContentProvider(uri.getAuthority(), 0);
            if (uri.getAuthority().endsWith(getContext().getPackageName() + ".fileprovider") ||
                (provider != null && getContext().getPackageName().equals(provider.packageName))) return;
            pending = uri;
            notifyListeners("sticker", new JSObject(), true);
        } catch (RuntimeException invalid) { pending = null; }
    }

    @PluginMethod
    public void takeSticker(PluginCall call) {
        Uri uri = pending;
        pending = null;
        if (uri == null) { call.resolve(new JSObject()); return; }
        new Thread(() -> {
            try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                if (input == null) throw new java.io.IOException();
                byte[] buffer = new byte[16384];
                int n;
                while ((n = input.read(buffer)) != -1) {
                    if (data.size() + n > LIMIT) throw new java.io.IOException();
                    data.write(buffer, 0, n);
                }
                byte[] bytes = data.toByteArray();
                android.graphics.BitmapFactory.Options info = new android.graphics.BitmapFactory.Options();
                info.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, info);
                if (info.outWidth < 1 || info.outHeight < 1 || (long)info.outWidth * info.outHeight > 25000000L ||
                    !("image/png".equals(info.outMimeType) || "image/webp".equals(info.outMimeType) ||
                    "image/jpeg".equals(info.outMimeType) || "image/gif".equals(info.outMimeType)))
                    throw new java.io.IOException();
                call.resolve(new JSObject().put("type", info.outMimeType)
                    .put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)));
            } catch (Exception error) { call.reject("Choose a PNG, WebP, GIF or JPEG up to 10 MB."); }
        }, "StickerImport").start();
    }

    // Android's document picker grants access to just the selected output.
    @PluginMethod
    public void save(PluginCall call) {
        String type = call.getString("type", "");
        String ext;
        switch (type) {
            case "image/png": ext = ".png"; break;
            case "image/jpeg": ext = ".jpg"; break;
            case "audio/wav": ext = ".wav"; break;
            default: call.reject("Unsupported file type."); return;
        }
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type).putExtra(Intent.EXTRA_TITLE, "ChatNOVA-" + System.currentTimeMillis() + ext);
        try { startActivityForResult(call, create, "saveResult"); }
        catch (RuntimeException unavailable) { call.reject("File picker unavailable."); }
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        Uri uri = result.getData().getData();
        new Thread(() -> {
            try {
                if (uri == null || !"content".equals(uri.getScheme())) throw new java.io.IOException();
                byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
                if (bytes.length == 0 || bytes.length > LIMIT) throw new java.io.IOException();
                try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new java.io.IOException();
                    out.write(bytes);
                }
                call.resolve(new JSObject().put("saved", true));
            } catch (Exception failed) { call.reject("Could not save the attachment."); }
        }, "SaveChatMedia").start();
    }
}
