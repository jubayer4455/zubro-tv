package net.janala.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.graphics.drawable.Drawable;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.util.ArrayList;
import java.util.List;

/**
 * Janala's main player on Android phones and TVs, built on VLC's engine (libVLC):
 * plays almost every file (MKV, HEVC, AVI, AC3/DTS audio …) and can seek even in MKVs without an index.
 * Bangla controls: seek bar, ±10 s, play/pause, audio, subtitles, speed, screen fit.
 * Gestures: drag sideways = seek, right side up/down = volume, left side = brightness, double-tap sides = ±10 s.
 * If VLC can't open a file at all, it hands over to the ExoPlayer activity (same result goes back to the app).
 */
public class JanalaVlcActivity extends Activity {
    private LibVLC vlc;
    private MediaPlayer mp;
    private VLCVideoLayout videoLayout;
    private AudioManager audio;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private FrameLayout controls;
    private TextView hud, timeNow, timeLen, speedBtn;
    private ImageView playBtn, unlockBtn;
    private boolean locked = false, hasNext = false;
    private String lang = "bn";
    private SeekBar bar;
    private boolean dragging = false;
    private long lengthMs = 0, lastTimeMs = 0, startMs = 0;
    private boolean started = false, handedOver = false, pausedByUser = false;
    private int voutCount = 0, timeTicks = 0;
    private String url, title, subsJson;

    // gestures
    private int mode = 0; // 0 none, 1 seek, 2 volume, 3 brightness
    private long seekStart, seekTo;
    private float startLevel;
    private int skipSecs = 0;
    private int scale = 0;

    private final Runnable hideHud = () -> hud.setVisibility(View.GONE);
    private final Runnable hideControls = () -> setControls(false);
    private final Runnable resetSkip = () -> skipSecs = 0;
    private final Runnable hideUnlock = () -> { if (unlockBtn != null) unlockBtn.setVisibility(View.GONE); };

    private String L(String bn, String en) { return "en".equals(lang) ? en : bn; }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();

        Intent in = getIntent();
        url = in.getStringExtra("url");
        title = in.getStringExtra("title");
        subsJson = in.getStringExtra("subs");
        startMs = in.getLongExtra("startMs", 0);
        hasNext = in.getBooleanExtra("hasNext", false);
        if (in.getStringExtra("lang") != null) lang = in.getStringExtra("lang");
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        videoLayout = new VLCVideoLayout(this);
        root.addView(videoLayout, match());

        View touch = new View(this);
        root.addView(touch, match());
        setupGestures(touch);

        hud = new TextView(this);
        hud.setTextColor(Color.WHITE);
        hud.setTextSize(22);
        hud.setGravity(Gravity.CENTER);
        hud.setPadding(48, 28, 48, 28);
        hud.setBackground(round(0x99000000, 36));
        hud.setVisibility(View.GONE);
        root.addView(hud, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

        controls = new FrameLayout(this);
        controls.addView(buildTopBar(), new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP));
        controls.addView(buildCenter(), new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        controls.addView(buildBottom(), new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        root.addView(controls, match());

        // screen lock: while locked only this button answers (tap the screen to show it)
        unlockBtn = iconCircle(R.drawable.ic_p_lock, 60, 0x99000000);
        unlockBtn.setContentDescription(L("আনলক", "Unlock"));
        unlockBtn.setOnClickListener(v -> setLocked(false));
        unlockBtn.setVisibility(View.GONE);
        FrameLayout.LayoutParams ulp = new FrameLayout.LayoutParams(dp(60), dp(60), Gravity.START | Gravity.CENTER_VERTICAL);
        ulp.leftMargin = dp(32);
        root.addView(unlockBtn, ulp);
        setContentView(root);

        ArrayList<String> opts = new ArrayList<>();
        // Balanced network caching & HTTP reconnect; avoid clock-synchro=0 / http-continuous which break MediaCodec frame rendering
        opts.add("--network-caching=3500");
        opts.add("--http-reconnect");
        opts.add("--audio-time-stretch");
        opts.add("--freetype-rel-fontsize=16");
        opts.add("--sub-autodetect-file");
        try {
            vlc = new LibVLC(this, opts);
            mp = new MediaPlayer(vlc);
        } catch (Throwable t) {
            handOver();
            return;
        }
        mp.attachViews(videoLayout, null, true, false);
        mp.setEventListener(this::onVlcEvent);

        Media m = new Media(vlc, Uri.parse(url));
        m.setHWDecoderEnabled(true, false);
        if (startMs > 0) m.addOption(":start-time=" + (startMs / 1000.0));
        mp.setMedia(m);
        m.release();
        mp.play();
        setControls(true);
        // If video hasn't rendered / advanced past 0:00 within 10 s, automatically hand over to ExoPlayer
        ui.postDelayed(() -> {
            if (isFinishing() || handedOver || pausedByUser) return;
            if (!started || (timeTicks < 2 && lastTimeMs <= startMs) || (timeTicks >= 3 && voutCount <= 0)) {
                handOver();
            }
        }, 10_000);
    }

    // ── VLC events ──
    private void onVlcEvent(MediaPlayer.Event e) {
        switch (e.type) {
            case MediaPlayer.Event.Playing:
                if (!started) {
                    started = true;
                    ui.post(() -> {
                        if (isFinishing() || mp == null) return;
                        addSubtitles();
                        preferLanguages();
                    });
                }
                ui.post(() -> {
                    if (isFinishing()) return;
                    if (mode == 0) hud.setVisibility(View.GONE);
                    playBtn.setImageResource(R.drawable.ic_p_pause);
                    bump();
                });
                break;
            case MediaPlayer.Event.Paused:
                ui.post(() -> {
                    if (!isFinishing()) playBtn.setImageResource(R.drawable.ic_p_play);
                });
                break;
            case MediaPlayer.Event.Vout:
                voutCount = e.getVoutCount();
                break;
            case MediaPlayer.Event.Buffering:
                // Never pop "বাফার হচ্ছে / Buffering %" text over the center of the video
                if (started && mode == 0 && e.getBuffering() >= 100f && hud.getVisibility() == View.VISIBLE) {
                    ui.post(hideHud);
                }
                break;
            case MediaPlayer.Event.LengthChanged: {
                final long len = e.getLengthChanged();
                lengthMs = len;
                ui.post(() -> {
                    if (!isFinishing()) timeLen.setText(fmt(len));
                });
                break;
            }
            case MediaPlayer.Event.TimeChanged: {
                final long t = e.getTimeChanged();
                lastTimeMs = t;
                timeTicks++;
                ui.post(() -> {
                    if (isFinishing()) return;
                    if (!dragging) {
                        timeNow.setText(fmt(t));
                        if (lengthMs > 0) bar.setProgress((int) (1000L * t / lengthMs));
                    }
                });
                break;
            }
            case MediaPlayer.Event.EndReached:
                ui.post(() -> finishWith(hasNext ? "next" : "ended"));
                break;
            case MediaPlayer.Event.EncounteredError:
                ui.post(() -> {
                    if (!started || timeTicks < 2) handOver();
                    else finishWith("error:vlc");
                });
                break;
        }
    }

    private void addSubtitles() {
        try {
            JSONArray arr = new JSONArray(subsJson == null ? "[]" : subsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.getJSONObject(i);
                mp.addSlave(0 /* subtitle */, Uri.parse(s.getString("url")), false);
            }
        } catch (Throwable ignored) { }
    }

    /** Bangla audio first, then Hindi, then English; subtitles stay off unless the viewer picks one */
    private void preferLanguages() {
        ui.postDelayed(() -> {
            if (mp == null) return;
            MediaPlayer.TrackDescription[] a = mp.getAudioTracks();
            if (a == null) return;
            String[][] prefs = { { "bengali", "bangla", "বাংলা", "[ben", "[bn" }, { "hindi", "[hin", "[hi]" } };
            for (String[] p : prefs)
                for (MediaPlayer.TrackDescription t : a) {
                    String n = t.name == null ? "" : t.name.toLowerCase();
                    for (String k : p) if (t.id >= 0 && n.contains(k)) { mp.setAudioTrack(t.id); return; }
                }
        }, 1200);
    }

    // ── controls ──
    private View buildTopBar() {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(12), dp(14), dp(28));
        row.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0xCC000000, 0x00000000 }));
        ImageView back = iconButton(R.drawable.ic_p_back, 26);
        back.setContentDescription(L("ফিরে যান", "Back"));
        back.setOnClickListener(v -> finishWith("back"));
        row.addView(back);
        TextView name = text(title == null ? "" : title, 17);
        name.setSingleLine(true);
        name.setPadding(dp(10), 0, 0, 0);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(name, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        return row;
    }

    private View buildCenter() {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER);
        View rew = skipButton(false);
        playBtn = iconCircle(R.drawable.ic_p_play, 76, 0x40000000);
        playBtn.setContentDescription(L("চালু / থামান", "Play / Pause"));
        playBtn.setOnClickListener(v -> togglePlay());
        View fwd = skipButton(true);
        row.addView(rew);
        row.addView(playBtn);
        row.addView(fwd);
        return row;
    }

    /** YouTube-style ±10 s: the round-arrow icon with "10" inside */
    private View skipButton(boolean forward) {
        FrameLayout f = new FrameLayout(this);
        ImageView ic = new ImageView(this);
        ic.setImageResource(R.drawable.ic_p_replay);
        if (forward) ic.setScaleX(-1f);
        f.addView(ic, new FrameLayout.LayoutParams(dp(48), dp(48), Gravity.CENTER));
        TextView n = text("10", 11);
        n.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        FrameLayout.LayoutParams np = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        np.topMargin = dp(3);
        f.addView(n, np);
        f.setFocusable(true);
        f.setBackground(focusBg(true));
        f.setContentDescription(forward ? L("১০ সেকেন্ড সামনে", "Forward 10 seconds") : L("১০ সেকেন্ড পিছনে", "Back 10 seconds"));
        f.setOnClickListener(v -> skip(forward ? 10 : -10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(64), dp(64));
        lp.setMargins(dp(26), 0, dp(26), 0);
        f.setLayoutParams(lp);
        return f;
    }

    private View buildBottom() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(40, 70, 40, 34);
        col.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[] { 0xCC000000, 0x00000000 }));
        bar = new SeekBar(this);
        bar.setMax(1000);
        bar.setPadding(24, 26, 24, 26);
        bar.getProgressDrawable().setColorFilter(0xFFE50914, android.graphics.PorterDuff.Mode.SRC_IN);
        bar.getThumb().setColorFilter(0xFFE50914, android.graphics.PorterDuff.Mode.SRC_IN);
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean user) {
                if (user && lengthMs > 0) timeNow.setText(fmt(lengthMs * p / 1000));
            }
            @Override public void onStartTrackingTouch(SeekBar s) { dragging = true; ui.removeCallbacks(hideControls); }
            @Override public void onStopTrackingTouch(SeekBar s) {
                dragging = false;
                if (mp != null && lengthMs > 0) { long t = lengthMs * s.getProgress() / 1000; mp.setTime(t); lastTimeMs = t; }
                bump();
            }
        });
        col.addView(bar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        LinearLayout times = new LinearLayout(this);
        times.setPadding(24, 0, 24, 0);
        timeNow = text("0:00", 15);
        timeLen = text("", 15);
        timeLen.setAlpha(0.7f);
        times.addView(timeNow);
        View gap = new View(this);
        times.addView(gap, new LinearLayout.LayoutParams(0, 1, 1f));
        times.addView(timeLen);
        col.addView(times);

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER);
        actions.setPadding(0, dp(6), 0, 0);
        speedBtn = action(R.drawable.ic_p_speed, L("স্পিড", "Speed") + " (1×)", v -> chooseSpeed());
        actions.addView(speedBtn);
        actions.addView(action(R.drawable.ic_p_lock, L("লক", "Lock"), v -> setLocked(true)));
        actions.addView(action(R.drawable.ic_p_audio, L("অডিও", "Audio"), v -> chooseAudio()));
        actions.addView(action(R.drawable.ic_p_subtitles, L("সাবটাইটেল", "Subtitles"), v -> chooseSubs()));
        actions.addView(action(R.drawable.ic_p_fit, L("স্ক্রিন", "Fit"), v -> cycleScale()));
        if (hasNext) actions.addView(action(R.drawable.ic_p_next, L("পরের পর্ব", "Next Ep."), v -> finishWith("next")));
        col.addView(actions);
        return col;
    }

    private void setLocked(boolean on) {
        locked = on;
        ui.removeCallbacks(hideUnlock);
        if (on) {
            setControls(false);
            unlockBtn.setVisibility(View.VISIBLE);
            ui.postDelayed(hideUnlock, 1500);
            showHud(L("স্ক্রিন লক — খুলতে লক আইকনে চাপুন", "Screen locked — tap the lock to unlock"), 1500);
        } else {
            unlockBtn.setVisibility(View.GONE);
            showHud(L("লক খোলা হয়েছে", "Unlocked"), 700);
            setControls(true);
        }
    }

    private void showUnlock() {
        unlockBtn.setVisibility(View.VISIBLE);
        unlockBtn.requestFocus();
        ui.removeCallbacks(hideUnlock);
        ui.postDelayed(hideUnlock, 2500);
    }

    private void setControls(boolean on) {
        if (on && locked) { showUnlock(); return; }
        controls.setVisibility(on ? View.VISIBLE : View.GONE);
        if (on) bump(); else immersive();
    }

    private void bump() {
        ui.removeCallbacks(hideControls);
        if (mp != null && mp.isPlaying()) ui.postDelayed(hideControls, 4000);
    }

    private void togglePlay() {
        if (mp == null) return;
        if (mp.isPlaying()) { pausedByUser = true; mp.pause(); setControls(true); ui.removeCallbacks(hideControls); }
        else { pausedByUser = false; mp.play(); bump(); }
    }

    private void skip(int secs) {
        if (mp == null) return;
        long t = Math.max(0, mp.getTime() + secs * 1000L);
        if (lengthMs > 0) t = Math.min(lengthMs - 1000, t);
        mp.setTime(t);
        lastTimeMs = t;
        timeNow.setText(fmt(t));
        if (lengthMs > 0) bar.setProgress((int) (1000L * t / lengthMs));
        bump();
    }

    // ── gestures ──
    private void setupGestures(View v) {
        GestureDetector gd = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent e) { mode = 0; return true; }

            @Override public boolean onScroll(MotionEvent e1, MotionEvent e2, float dX, float dY) {
                if (e1 == null || mp == null || locked) return false;
                float dx = e2.getX() - e1.getX(), dy = e2.getY() - e1.getY();
                int w = v.getWidth(), h = v.getHeight();
                if (mode == 0) {
                    if (Math.abs(dx) < 30 && Math.abs(dy) < 30) return false;
                    if (Math.abs(dx) > Math.abs(dy)) { mode = 1; seekStart = mp.getTime(); }
                    else if (e1.getX() > w / 2f) { mode = 2; startLevel = audio.getStreamVolume(AudioManager.STREAM_MUSIC); }
                    else { mode = 3; float b = getWindow().getAttributes().screenBrightness; startLevel = b < 0 ? 0.5f : b; }
                }
                if (mode == 1) {
                    float frac = dx / w;
                    double delta = Math.signum(frac) * (Math.abs(frac) < 0.5 ? Math.abs(frac) * 180_000 : 90_000 + (Math.abs(frac) - 0.5) * 900_000);
                    long dur = lengthMs > 0 ? lengthMs : Long.MAX_VALUE;
                    seekTo = Math.max(0, Math.min(dur - 1000, seekStart + (long) delta));
                    long d = seekTo - seekStart;
                    showHud(fmt(seekTo) + "\n" + (d >= 0 ? "+" : "−") + fmt(Math.abs(d)), 0);
                } else if (mode == 2) {
                    int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int vol = Math.round(Math.max(0, Math.min(max, startLevel - dy / h * max * 1.4f)));
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, vol, 0);
                    showHud(Math.round(100f * vol / max) + "%", 0, R.drawable.ic_p_volume);
                } else if (mode == 3) {
                    float b = Math.max(0.02f, Math.min(1f, startLevel - dy / h * 1.4f));
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = b;
                    getWindow().setAttributes(lp);
                    showHud(Math.round(b * 100) + "%", 0, R.drawable.ic_p_bright);
                }
                return true;
            }

            @Override public boolean onDoubleTap(MotionEvent e) {
                if (mp == null) return false;
                if (locked) { showUnlock(); return true; }
                float x = e.getX(), w = v.getWidth();
                if (x < w * 0.35f || x > w * 0.65f) {
                    boolean fwd = x > w * 0.65f;
                    skipSecs += 10;
                    skip(fwd ? 10 : -10);
                    showHud((fwd ? "+" : "−") + skipSecs + L(" সে", "s"), 700);
                    ui.removeCallbacks(resetSkip);
                    ui.postDelayed(resetSkip, 800);
                } else togglePlay();
                return true;
            }

            @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                if (locked) { showUnlock(); return true; }
                setControls(controls.getVisibility() != View.VISIBLE);
                return true;
            }
        });
        v.setOnTouchListener((view, ev) -> {
            boolean handled = gd.onTouchEvent(ev);
            int a = ev.getActionMasked();
            if ((a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) && mode != 0) {
                if (mode == 1 && mp != null) { mp.setTime(seekTo); lastTimeMs = seekTo; }
                // showHud() posts its update; queue the hide behind any pending one, or a late
                // "☀ 40%" from the last move would cancel it and stay on screen
                ui.post(() -> { ui.removeCallbacks(hideHud); ui.postDelayed(hideHud, 500); });
                mode = 0;
            }
            return handled;
        });
    }

    // ── menus ──
    private static String niceTrack(String n) {
        if (n == null) return "";
        String l = n.toLowerCase();
        String lang = l.contains("bengali") || l.contains("bangla") || l.contains("[ben") ? "বাংলা" : l.contains("hindi") || l.contains("[hin") ? "हिन्दी" : l.contains("english") || l.contains("[eng") ? "English" : null;
        return lang == null ? n : lang + "  ·  " + n;
    }

    private void chooseAudio() {
        if (mp == null) return;
        MediaPlayer.TrackDescription[] a = mp.getAudioTracks();
        List<MediaPlayer.TrackDescription> list = new ArrayList<>();
        if (a != null) for (MediaPlayer.TrackDescription t : a) if (t.id >= 0) list.add(t);
        if (list.size() <= 1) { showHud(L("এই ভিডিওতে একটাই অডিও", "Only one audio track"), 1500); return; }
        int cur = mp.getAudioTrack();
        String[] labels = new String[list.size()];
        for (int i = 0; i < list.size(); i++) labels[i] = (list.get(i).id == cur ? "✓  " : "     ") + niceTrack(list.get(i).name);
        dialog(L("অডিও / ভাষা", "Audio / language"), labels, w -> mp.setAudioTrack(list.get(w).id));
    }

    private void chooseSubs() {
        if (mp == null) return;
        MediaPlayer.TrackDescription[] s = mp.getSpuTracks();
        List<MediaPlayer.TrackDescription> list = new ArrayList<>();
        if (s != null) for (MediaPlayer.TrackDescription t : s) if (t.id >= 0) list.add(t);
        if (list.isEmpty()) { showHud(L("এই ভিডিওতে সাবটাইটেল নেই", "No subtitles in this video"), 1500); return; }
        int cur = mp.getSpuTrack();
        String[] labels = new String[list.size() + 1];
        labels[0] = (cur < 0 ? "✓  " : "     ") + L("বন্ধ", "Off");
        for (int i = 0; i < list.size(); i++) labels[i + 1] = (list.get(i).id == cur ? "✓  " : "     ") + niceTrack(list.get(i).name);
        dialog(L("সাবটাইটেল", "Subtitles"), labels, w -> mp.setSpuTrack(w == 0 ? -1 : list.get(w - 1).id));
    }

    private void chooseSpeed() {
        final float[] speeds = { 0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f };
        float cur = mp == null ? 1f : mp.getRate();
        String[] labels = new String[speeds.length];
        for (int i = 0; i < speeds.length; i++) labels[i] = (Math.abs(speeds[i] - cur) < 0.01 ? "✓  " : "     ") + fmtSpeed(speeds[i]);
        dialog(L("স্পিড", "Speed"), labels, w -> { mp.setRate(speeds[w]); speedBtn.setText(L("স্পিড", "Speed") + " (" + fmtSpeed(speeds[w]) + ")"); });
    }

    private void cycleScale() {
        if (mp == null) return;
        scale = (scale + 1) % 3;
        MediaPlayer.ScaleType[] t = { MediaPlayer.ScaleType.SURFACE_BEST_FIT, MediaPlayer.ScaleType.SURFACE_FIT_SCREEN, MediaPlayer.ScaleType.SURFACE_FILL };
        String[] names = { L("পুরো ছবি", "Fit"), L("স্ক্রিন জুড়ে (জুম)", "Zoom to fill"), L("টেনে ভরানো", "Stretch") };
        mp.setVideoScale(t[scale]);
        showHud(names[scale], 900);
    }

    private interface Pick { void run(int which); }

    private void dialog(String t, String[] labels, Pick p) {
        ui.removeCallbacks(hideControls);
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(t)
                .setItems(labels, (d, w) -> { p.run(w); bump(); })
                .setOnCancelListener(d -> bump())
                .show();
    }

    // ── TV remote ──
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            int k = e.getKeyCode();
            if (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_MEDIA_PLAY || k == KeyEvent.KEYCODE_MEDIA_PAUSE) { togglePlay(); return true; }
            if (k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) { skip(30); return true; }
            if (k == KeyEvent.KEYCODE_MEDIA_REWIND) { skip(-30); return true; }
            if (locked) {
                if (k == KeyEvent.KEYCODE_BACK) { setLocked(false); return true; }
                if (unlockBtn.getVisibility() != View.VISIBLE) { showUnlock(); return true; }
                return super.dispatchKeyEvent(e);
            }
            if (controls.getVisibility() != View.VISIBLE) {
                if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER) { togglePlay(); setControls(true); playBtn.requestFocus(); return true; }
                if (k == KeyEvent.KEYCODE_DPAD_LEFT) { skip(-10); showHud("−10" + L(" সে", "s"), 600); return true; }
                if (k == KeyEvent.KEYCODE_DPAD_RIGHT) { skip(10); showHud("+10" + L(" সে", "s"), 600); return true; }
                if (k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN) { setControls(true); playBtn.requestFocus(); return true; }
            } else bump();
        }
        return super.dispatchKeyEvent(e);
    }

    // ── helpers ──
    private void releasePlayer() {
        if (mp != null) {
            try { mp.setEventListener(null); } catch (Throwable ignored) { }
            try { mp.stop(); mp.detachViews(); } catch (Throwable ignored) { }
            try { mp.release(); } catch (Throwable ignored) { }
            mp = null;
        }
        if (vlc != null) {
            try { vlc.release(); } catch (Throwable ignored) { }
            vlc = null;
        }
    }

    private void handOver() {
        if (handedOver) return;
        handedOver = true;
        releasePlayer();
        Intent i = new Intent(this, JanalaPlayerActivity.class);
        i.putExtras(getIntent());
        if (lastTimeMs > 0) i.putExtra("startMs", lastTimeMs);
        i.addFlags(Intent.FLAG_ACTIVITY_FORWARD_RESULT);
        startActivity(i);
        finish();
    }

    private void finishWith(String reason) {
        if (isFinishing()) return;
        Intent out = new Intent();
        out.putExtra("position", mp != null ? Math.max(lastTimeMs, 0) : 0L);
        out.putExtra("duration", lengthMs);
        out.putExtra("reason", reason);
        setResult(RESULT_OK, out);
        finish();
    }

    @Override public void onBackPressed() {
        if (locked) { showUnlock(); return; }
        finishWith("back");
    }

    @Override protected void onPause() {
        super.onPause();
        if (mp != null && mp.isPlaying()) mp.pause();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        releasePlayer();
        super.onDestroy();
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    private void showHud(String text, long keepMs) { showHud(text, keepMs, 0); }

    private void showHud(String text, long keepMs, int icon) {
        if (Looper.myLooper() != Looper.getMainLooper()) { ui.post(() -> showHud(text, keepMs, icon)); return; }
        Drawable d = icon != 0 ? getDrawable(icon) : null;
        if (d != null) d.setBounds(0, 0, dp(28), dp(28));
        hud.setCompoundDrawablesRelative(d, null, null, null);
        hud.setCompoundDrawablePadding(dp(10));
        hud.setText(text);
        hud.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hideHud);
        if (keepMs > 0) ui.postDelayed(hideHud, keepMs);
    }

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
    }

    private static GradientDrawable round(int color, float r) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(r);
        return g;
    }

    private TextView text(String s, int sp) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(Color.WHITE);
        t.setTextSize(sp);
        return t;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    /** white ring when a TV remote focuses a control */
    private android.graphics.drawable.StateListDrawable focusBg(boolean oval) {
        android.graphics.drawable.StateListDrawable sl = new android.graphics.drawable.StateListDrawable();
        GradientDrawable f = new GradientDrawable();
        if (oval) f.setShape(GradientDrawable.OVAL); else f.setCornerRadius(dp(10));
        f.setColor(0x33FFFFFF);
        f.setStroke(dp(2), Color.WHITE);
        sl.addState(new int[] { android.R.attr.state_focused }, f);
        sl.addState(new int[] {}, new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        return sl;
    }

    private ImageView iconButton(int res, int sizeDp) {
        ImageView v = new ImageView(this);
        v.setImageResource(res);
        int pad = dp(10);
        v.setPadding(pad, pad, pad, pad);
        v.setFocusable(true);
        v.setBackground(focusBg(true));
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp) + 2 * pad, dp(sizeDp) + 2 * pad));
        return v;
    }

    private ImageView iconCircle(int res, int sizeDp, int color) {
        ImageView v = new ImageView(this);
        v.setImageResource(res);
        int pad = Math.round(dp(sizeDp) * 0.24f);
        v.setPadding(pad, pad, pad, pad);
        android.graphics.drawable.StateListDrawable sl = new android.graphics.drawable.StateListDrawable();
        GradientDrawable on = new GradientDrawable(); on.setShape(GradientDrawable.OVAL); on.setColor(color); on.setStroke(dp(2), Color.WHITE);
        GradientDrawable off = new GradientDrawable(); off.setShape(GradientDrawable.OVAL); off.setColor(color);
        sl.addState(new int[] { android.R.attr.state_focused }, on);
        sl.addState(new int[] {}, off);
        v.setBackground(sl);
        v.setFocusable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.setMargins(dp(26), 0, dp(26), 0);
        v.setLayoutParams(lp);
        return v;
    }

    /** Netflix-style bottom action: small icon + label */
    private TextView action(int res, String label, View.OnClickListener l) {
        TextView t = text(label, 13);
        Drawable d = getDrawable(res);
        if (d != null) d.setBounds(0, 0, dp(20), dp(20));
        t.setCompoundDrawablesRelative(d, null, null, null);
        t.setCompoundDrawablePadding(dp(7));
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setPadding(dp(12), dp(9), dp(12), dp(9));
        t.setBackground(focusBg(false));
        t.setFocusable(true);
        t.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(6), 0, dp(6), 0);
        t.setLayoutParams(lp);
        return t;
    }

    private static String fmt(long ms) {
        long s = Math.max(0, ms / 1000);
        long h = s / 3600, m = (s % 3600) / 60, ss = s % 60;
        return h > 0 ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, ss) : String.format(java.util.Locale.US, "%d:%02d", m, ss);
    }

    private static String fmtSpeed(float s) {
        return (s == Math.round(s) ? String.valueOf((int) s) : String.valueOf(s)) + "×";
    }
}
