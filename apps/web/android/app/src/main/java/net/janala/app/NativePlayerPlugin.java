package net.janala.app;

import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens Janala's player (VLC engine, ExoPlayer as fallback) and returns where the viewer stopped (for "Continue watching"). */
@CapacitorPlugin(name = "NativePlayer")
public class NativePlayerPlugin extends Plugin {
    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            call.reject("Invalid url");
            return;
        }
        // VLC engine plays almost everything; "exo" asks for the older ExoPlayer screen
        boolean exo = "exo".equals(call.getString("engine", "vlc"));
        Intent i = new Intent(getContext(), exo ? JanalaPlayerActivity.class : JanalaVlcActivity.class);
        i.putExtra("url", url);
        i.putExtra("title", call.getString("title", ""));
        i.putExtra("hasNext", Boolean.TRUE.equals(call.getBoolean("hasNext", false)));
        i.putExtra("lang", call.getString("lang", "bn"));
        i.putExtra("startMs", (long) (call.getDouble("startSec", 0.0) * 1000));
        JSArray subs = call.getArray("subs", new JSArray());
        i.putExtra("subs", subs.toString());
        startActivityForResult(call, i, "onDone");
    }

    @ActivityCallback
    private void onDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        Intent d = result.getData();
        ret.put("position", d == null ? 0 : d.getLongExtra("position", 0) / 1000.0);
        ret.put("duration", d == null ? 0 : d.getLongExtra("duration", 0) / 1000.0);
        ret.put("reason", d == null ? "back" : d.getStringExtra("reason"));
        call.resolve(ret);
    }
}
