package net.janala.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens a video in VLC / MX Player / the TV's own player.
 * Shows Android's "Open with" chooser so the user picks their favourite player once.
 */
@CapacitorPlugin(name = "ExternalPlayer")
public class ExternalPlayerPlugin extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        String title = call.getString("title", "ZUBRO TV");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            call.reject("Invalid url");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(Uri.parse(url), url.contains(".m3u8") ? "application/x-mpegURL" : "video/*");
        intent.putExtra("title", title);           // MX Player & VLC read this
        intent.putExtra("android.intent.extra.TITLE", title);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(Intent.createChooser(intent, title));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No video player installed");
        }
    }
}
