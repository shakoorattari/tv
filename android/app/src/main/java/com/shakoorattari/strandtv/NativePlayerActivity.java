package com.shakoorattari.strandtv;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;

/**
 * Plays direct video files natively with Media3 (hardware decoding, remote and gamepad controls, audio focus).
 * The web player drives it through TvActivity and gets state back as strandNativeEvent calls. YouTube and other
 * embeds stay in the WebView.
 */
public final class NativePlayerActivity extends Activity {
    interface Events { void on(String name, long positionMs, long durationMs); }

    static volatile Events events;
    private static NativePlayerActivity live;
    // True from the request until the activity exists, so TvActivity doesn't pause the page while this one starts.
    static volatile boolean launching;

    static boolean isOpen() { return live != null || launching; }

    /** Commands from the web player: close, seek, resume, pause. */
    static void command(String name, long positionMs) {
        NativePlayerActivity activity = live;
        if (activity != null) activity.runOnUiThread(() -> activity.apply(name, positionMs));
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private boolean finished;
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            emit("tick");
            main.postDelayed(this, 500);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        live = this;
        launching = false;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        String url = getIntent().getStringExtra("url");
        if (url == null || !url.startsWith("https://")) { finish(); return; }
        PlayerView view = new PlayerView(this);
        view.setBackgroundColor(0xFF000000);
        view.setControllerShowTimeoutMs(4000);
        setContentView(view);
        view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        player = new ExoPlayer.Builder(this)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .build();
        view.setPlayer(player);
        player.setMediaItem(new MediaItem.Builder().setUri(Uri.parse(url))
            .setMediaMetadata(new MediaMetadata.Builder().setTitle(getIntent().getStringExtra("title")).build()).build());
        long start = getIntent().getLongExtra("position", 0);
        if (start > 0) player.seekTo(start);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_ENDED) { finished = true; emit("ended"); finish(); }
                else if (playbackState == Player.STATE_BUFFERING) emit("buffering");
                else if (playbackState == Player.STATE_READY && player.getPlayWhenReady()) emit("playing");
            }
            @Override public void onIsPlayingChanged(boolean playing) { emit(playing ? "playing" : player.getPlaybackState() == Player.STATE_READY ? "paused" : "buffering"); }
            @Override public void onPlayerError(PlaybackException error) { finished = true; emit("error"); finish(); }
        });
        player.prepare();
        player.play();
        view.requestFocus();
        main.postDelayed(ticker, 500);
    }

    private void emit(String name) {
        Events target = events;
        if (target == null || player == null) return;
        long duration = player.getDuration();
        target.on(name, Math.max(0, player.getCurrentPosition()), duration == C.TIME_UNSET ? 0 : Math.max(0, duration));
    }

    private void apply(String name, long positionMs) {
        if (player == null) return;
        switch (name) {
            case "close": finish(); break;
            case "seek": player.seekTo(Math.max(0, positionMs)); break;
            case "resume": player.play(); break;
            case "pause": player.pause(); break;
            default: break;
        }
    }

    @Override protected void onStop() {
        if (player != null) player.pause();
        super.onStop();
    }

    @Override protected void onDestroy() {
        main.removeCallbacks(ticker);
        if (player != null) {
            if (!finished) emit("closed");
            player.release();
            player = null;
        }
        if (live == this) live = null;
        super.onDestroy();
    }
}
