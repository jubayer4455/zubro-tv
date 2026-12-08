package net.janala.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.LinearLayout;
import androidx.media3.common.Format;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.widget.TextView;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Janala's own full-screen player for Android phones and Android TV (Media3 / ExoPlayer, free & open source).
 * Plays MKV / MP4 / HLS, HEVC where the device supports it, and lets the viewer switch the audio
 * language and subtitles that are INSIDE the file (gear and CC buttons), plus .srt/.vtt files from the server.
 */
@OptIn(markerClass = UnstableApi.class)
public class JanalaPlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private boolean triedOnce = false;
    // swipe gestures (MX Player style)
    private TextView hud;
    private AudioManager audio;
    private int mode = 0; // 0 none, 1 seek, 2 volume, 3 brightness
    private long seekStart, seekTo;
    private float startLevel;
    private int skipSecs = 0;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable hideHud = () -> { if (hud != null) hud.setVisibility(View.GONE); };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        Intent in = getIntent();
        String url = in.getStringExtra("url");
        String title = in.getStringExtra("title");
        long startMs = in.getLongExtra("startMs", 0);

        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
                .setEnableDecoderFallback(true)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER);
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 60_000, 1_000, 2_000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(10_000)
                .setReadTimeoutMs(15_000)
                .setUserAgent("Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
        player = new ExoPlayer.Builder(this, renderers)
                .setLoadControl(loadControl)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
                .setSeekBackIncrementMs(10_000)
                .setSeekForwardIncrementMs(10_000)
                .build();
        // prefer Bangla, then English audio/subtitles when the file has several
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguages("bn", "ben", "hi", "en")
                .setPreferredTextLanguages("en", "bn")
                .build());

        view = new PlayerView(this);
        view.setBackgroundColor(Color.BLACK);
        view.setPlayer(player);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER);
        view.setShowSubtitleButton(true);
        view.setShowNextButton(false);
        view.setShowPreviousButton(false);
        view.setShowFastForwardButton(true);
        view.setShowRewindButton(true);
        view.setControllerShowTimeoutMs(3500);
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setKeepScreenOn(true);
        FrameLayout root = new FrameLayout(this);
        root.addView(view, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        hud = new TextView(this);
        hud.setTextColor(Color.WHITE);
        hud.setTextSize(22);
        hud.setGravity(Gravity.CENTER);
        hud.setPadding(48, 28, 48, 28);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0x99000000);
        bg.setCornerRadius(36);
        hud.setBackground(bg);
        hud.setVisibility(View.GONE);
        root.addView(hud, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        View top = buildTopBar(title);
        root.addView(top, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP));
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> top.setVisibility(visibility));
        view.setShowSubtitleButton(false); // our labelled buttons replace the bare CC icon
        setContentView(root);
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        setupGestures();

        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (url != null && url.contains(".m3u8")) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        List<MediaItem.SubtitleConfiguration> subs = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(in.getStringExtra("subs") == null ? "[]" : in.getStringExtra("subs"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.getJSONObject(i);
                String su = s.getString("url");
                String lower = su.toLowerCase();
                String mime = lower.endsWith(".vtt") ? MimeTypes.TEXT_VTT : (lower.endsWith(".ass") || lower.endsWith(".ssa")) ? MimeTypes.TEXT_SSA : MimeTypes.APPLICATION_SUBRIP;
                subs.add(new MediaItem.SubtitleConfiguration.Builder(Uri.parse(su)).setMimeType(mime).setLabel(s.optString("label", "Subtitle"))
                        .setSelectionFlags(i == 0 ? C.SELECTION_FLAG_DEFAULT : 0).build());
            }
        } catch (Exception ignored) { }
        item.setSubtitleConfigurations(subs);
        if (title != null) item.setMediaMetadata(new androidx.media3.common.MediaMetadata.Builder().setTitle(title).build());

        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) {
                if (!triedOnce) { triedOnce = true; player.prepare(); player.play(); return; }
                finishWith("error:" + error.getErrorCodeName());
            }
            @Override public void onPlaybackStateChanged(int s) {
                if (s == Player.STATE_ENDED) finishWith("ended");
                if (s == Player.STATE_READY) ui.postDelayed(checkSeekable, 2500);
            }
        });
        player.setMediaItem(item.build(), startMs);
        player.prepare();
        player.play();
    }

    private static String fmt(long ms) {
        long s = Math.max(0, ms / 1000);
        long h = s / 3600, m = (s % 3600) / 60, ss = s % 60;
        return h > 0 ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, ss) : String.format(java.util.Locale.US, "%d:%02d", m, ss);
    }

    private void showHud(String text, long keepMs) {
        hud.setText(text);
        hud.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hideHud);
        if (keepMs > 0) ui.postDelayed(hideHud, keepMs);
    }

    /** drag sideways = seek, right side up/down = volume, left side = brightness, double-tap sides = ±10 s */
    private void setupGestures() {
        GestureDetector gd = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent e) {
                mode = 0;
                return true;
            }

            @Override public boolean onScroll(MotionEvent e1, MotionEvent e2, float distanceX, float distanceY) {
                if (e1 == null || player == null) return false;
                float dx = e2.getX() - e1.getX(), dy = e2.getY() - e1.getY();
                int w = view.getWidth(), h = view.getHeight();
                if (mode == 0) {
                    if (Math.abs(dx) < 30 && Math.abs(dy) < 30) return false;
                    if (Math.abs(dx) > Math.abs(dy)) { mode = 1; seekStart = player.getCurrentPosition(); }
                    else if (e1.getX() > w / 2f) { mode = 2; startLevel = audio.getStreamVolume(AudioManager.STREAM_MUSIC); }
                    else {
                        mode = 3;
                        float b = getWindow().getAttributes().screenBrightness;
                        startLevel = b < 0 ? 0.5f : b;
                    }
                    view.hideController();
                }
                if (mode == 1) {
                    float frac = dx / w;
                    double delta = Math.signum(frac) * (Math.abs(frac) < 0.5 ? Math.abs(frac) * 180_000 : 90_000 + (Math.abs(frac) - 0.5) * 900_000);
                    long dur = player.getDuration() > 0 ? player.getDuration() : Long.MAX_VALUE;
                    seekTo = Math.max(0, Math.min(dur - 1000, seekStart + (long) delta));
                    long d = seekTo - seekStart;
                    showHud(fmt(seekTo) + "\n" + (d >= 0 ? "+" : "−") + fmt(Math.abs(d)), 0);
                } else if (mode == 2) {
                    int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int v = Math.round(Math.max(0, Math.min(max, startLevel - dy / h * max * 1.4f)));
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, v, 0);
                    showHud("🔊 " + Math.round(100f * v / max) + "%", 0);
                } else if (mode == 3) {
                    float b = Math.max(0.02f, Math.min(1f, startLevel - dy / h * 1.4f));
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = b;
                    getWindow().setAttributes(lp);
                    showHud("☀ " + Math.round(b * 100) + "%", 0);
                }
                return true;
            }

            @Override public boolean onDoubleTap(MotionEvent e) {
                if (player == null) return false;
                float x = e.getX(), w = view.getWidth();
                if (x < w * 0.35f || x > w * 0.65f) {
                    boolean fwd = x > w * 0.65f;
                    skipSecs += 10;
                    if (fwd) player.seekForward(); else player.seekBack();
                    showHud((fwd ? "⏩ " : "⏪ ") + skipSecs + " সে", 700);
                    ui.removeCallbacks(resetSkip);
                    ui.postDelayed(resetSkip, 800);
                } else {
                    if (player.isPlaying()) player.pause(); else player.play();
                }
                return true;
            }

            @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                if (view.isControllerFullyVisible()) view.hideController(); else view.showController();
                return true;
            }
        });
        view.setOnTouchListener((v, ev) -> {
            boolean handled = gd.onTouchEvent(ev);
            int a = ev.getActionMasked();
            if ((a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) && mode != 0) {
                if (mode == 1 && player != null) player.seekTo(seekTo);
                ui.removeCallbacks(hideHud);
                ui.postDelayed(hideHud, 500);
                mode = 0;
            }
            return handled;
        });
    }

    private final Runnable resetSkip = () -> skipSecs = 0;

    /** Some files (MKV without an index, servers without byte ranges) can't be seeked by ExoPlayer:
     *  the bar and ±10 buttons go grey. Hand over to Janala's own player at the same spot instead. */
    private boolean handedOver = false;
    private final Runnable checkSeekable = () -> {
        if (handedOver || player == null || isFinishing()) return;
        if (player.isCurrentMediaItemLive()) return;
        if (!player.isCurrentMediaItemSeekable()) {
            handedOver = true;
            showHud("এই ফাইলে টানা যায় না\nZUBRO TV প্লেয়ারে খুলছি…", 0);
            ui.postDelayed(() -> finishWith("unseekable"), 1200);
        }
    };

    // ── clear Bangla buttons on top: back · title · Audio · Subtitle · Speed · Screen ──
    private TextView speedBtn;
    private int resize = 0;

    private TextView chip(String text, View.OnClickListener l) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(15);
        t.setPadding(34, 18, 34, 18);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0x33FFFFFF);
        bg.setCornerRadius(60);
        t.setBackground(bg);
        t.setFocusable(true);
        t.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(14, 0, 0, 0);
        t.setLayoutParams(lp);
        return t;
    }

    private View buildTopBar(String title) {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(36, 30, 36, 60);
        GradientDrawable shade = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0xCC000000, 0x00000000 });
        bar.setBackground(shade);
        TextView back = new TextView(this);
        back.setText("←");
        back.setTextColor(Color.WHITE);
        back.setTextSize(26);
        back.setPadding(10, 0, 30, 0);
        back.setOnClickListener(v -> finishWith("back"));
        bar.addView(back);
        TextView name = new TextView(this);
        name.setText(title == null ? "" : title);
        name.setTextColor(Color.WHITE);
        name.setTextSize(17);
        name.setSingleLine(true);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bar.addView(name, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(chip("🔊 অডিও", v -> chooseTrack(C.TRACK_TYPE_AUDIO, "অডিও / ভাষা")));
        bar.addView(chip("💬 সাবটাইটেল", v -> chooseTrack(C.TRACK_TYPE_TEXT, "সাবটাইটেল")));
        speedBtn = chip("⏩ 1×", v -> chooseSpeed());
        bar.addView(speedBtn);
        bar.addView(chip("⛶ স্ক্রিন", v -> cycleResize()));
        return bar;
    }

    private static String langName(String code) {
        if (code == null || code.isEmpty() || code.equals("und")) return null;
        switch (code) {
            case "bn": case "ben": return "বাংলা";
            case "hi": case "hin": return "हिन्दी";
            case "en": case "eng": return "English";
            default:
                String n = new java.util.Locale(code).getDisplayLanguage(java.util.Locale.ENGLISH);
                return n == null || n.isEmpty() ? code : n;
        }
    }

    private void chooseTrack(int type, String title) {
        if (player == null) return;
        List<String> labels = new ArrayList<>();
        List<Runnable> actions = new ArrayList<>();
        boolean anyOn = false;
        int n = 0;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() != type) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                Format f = g.getTrackFormat(i);
                n++;
                String lang = langName(f.language);
                String label = f.label != null && !f.label.isEmpty() ? f.label + (lang != null && !f.label.contains(lang) ? " (" + lang + ")" : "") : lang != null ? lang : (type == C.TRACK_TYPE_AUDIO ? "অডিও " : "সাবটাইটেল ") + n;
                if (type == C.TRACK_TYPE_AUDIO && f.channelCount > 0) label += f.channelCount >= 6 ? "  · 5.1" : f.channelCount == 2 ? "  · Stereo" : "";
                boolean on = g.isTrackSelected(i);
                anyOn |= on;
                labels.add((on ? "✓  " : "     ") + label);
                final Tracks.Group group = g;
                final int idx = i;
                actions.add(() -> player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .setTrackTypeDisabled(type, false)
                        .setOverrideForType(new TrackSelectionOverride(group.getMediaTrackGroup(), idx))
                        .build()));
            }
        }
        if (type == C.TRACK_TYPE_TEXT) {
            labels.add(0, (anyOn ? "     " : "✓  ") + "বন্ধ");
            actions.add(0, () -> player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()));
        }
        if (labels.isEmpty() || (type == C.TRACK_TYPE_TEXT && labels.size() == 1)) {
            showHud(type == C.TRACK_TYPE_AUDIO ? "এই ভিডিওতে একটাই অডিও" : "এই ভিডিওতে সাবটাইটেল নেই", 1500);
            return;
        }
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(title)
                .setItems(labels.toArray(new String[0]), (d, w) -> actions.get(w).run())
                .show();
    }

    private void chooseSpeed() {
        final float[] speeds = { 0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f };
        String[] labels = new String[speeds.length];
        float cur = player == null ? 1f : player.getPlaybackParameters().speed;
        for (int i = 0; i < speeds.length; i++) labels[i] = (Math.abs(speeds[i] - cur) < 0.01 ? "✓  " : "     ") + fmtSpeed(speeds[i]);
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("স্পিড")
                .setItems(labels, (d, w) -> {
                    player.setPlaybackSpeed(speeds[w]);
                    speedBtn.setText("⏩ " + fmtSpeed(speeds[w]));
                })
                .show();
    }

    private static String fmtSpeed(float s) {
        return (s == Math.round(s) ? String.valueOf((int) s) : String.valueOf(s)) + "×";
    }

    private void cycleResize() {
        resize = (resize + 1) % 3;
        int[] modes = { AspectRatioFrameLayout.RESIZE_MODE_FIT, AspectRatioFrameLayout.RESIZE_MODE_ZOOM, AspectRatioFrameLayout.RESIZE_MODE_FILL };
        String[] names = { "পুরো ছবি", "স্ক্রিন জুড়ে (জুম)", "টেনে ভরানো" };
        view.setResizeMode(modes[resize]);
        showHud(names[resize], 900);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        // TV remote: OK / play-pause keys work even when the controls are hidden
        if (e.getAction() == KeyEvent.ACTION_DOWN && !view.isControllerFullyVisible()) {
            int k = e.getKeyCode();
            if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER || k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                if (player.isPlaying()) player.pause(); else player.play();
                view.showController();
                return true;
            }
            if (k == KeyEvent.KEYCODE_DPAD_LEFT) { player.seekBack(); view.showController(); return true; }
            if (k == KeyEvent.KEYCODE_DPAD_RIGHT) { player.seekForward(); view.showController(); return true; }
        }
        return view.dispatchKeyEvent(e) || super.dispatchKeyEvent(e);
    }

    private void finishWith(String reason) {
        Intent out = new Intent();
        if (player != null) {
            out.putExtra("position", player.getCurrentPosition());
            out.putExtra("duration", player.getDuration() == C.TIME_UNSET ? 0 : player.getDuration());
        }
        out.putExtra("reason", reason);
        setResult(RESULT_OK, out);
        finish();
    }

    @Override public void onBackPressed() { finishWith("back"); }

    @Override protected void onPause() { super.onPause(); if (player != null) player.pause(); }

    @Override protected void onDestroy() {
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }
}
