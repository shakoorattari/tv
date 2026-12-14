package com.shakoorattari.strandtv;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The one MediaSession behind Android Auto, Bluetooth controls and the lock screen. The web player publishes its
 * state here (see publish() in player.js) and car buttons come back as strandMediaCommand(name, value) calls.
 * Cars get title, artwork and transport controls; Android Auto does not draw video, so the picture stays on the phone.
 */
final class CarSession {
    interface Commands { void run(String name, double value); }

    private static CarSession instance;
    private final Context app;
    private final MediaSession session;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Commands commands;
    private String artUrl = "";
    private Bitmap art;
    private boolean playing;

    static synchronized CarSession get(Context context) {
        if (instance == null) instance = new CarSession(context.getApplicationContext());
        return instance;
    }

    private CarSession(Context context) {
        app = context;
        session = new MediaSession(app, "StrandTV");
        session.setSessionActivity(android.app.PendingIntent.getActivity(app, 0,
            new Intent(app, TvActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT));
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play", 0); }
            @Override public void onPause() { send("pause", 0); }
            @Override public void onSkipToNext() { send("next", 0); }
            @Override public void onSkipToPrevious() { send("previous", 0); }
            @Override public void onFastForward() { send("forward", 0); }
            @Override public void onRewind() { send("rewind", 0); }
            @Override public void onSeekTo(long position) { send("seek", position / 1000.0); }
            @Override public void onPlayFromSearch(String query, android.os.Bundle extras) { send("play", 0); }
            @Override public void onPlayFromMediaId(String id, android.os.Bundle extras) { send("play", 0); }
        });
        session.setPlaybackState(state(PlaybackState.STATE_NONE, 0, false, false));
    }

    MediaSession.Token token() { return session.getSessionToken(); }

    boolean isPlaying() { return playing; }

    /** Used by the car video screen's buttons. */
    void command(String name, double value) { send(name, value); }

    void attach(Commands next) { commands = next; }

    void detach(Commands owner) { if (commands == owner) commands = null; }

    private void send(String name, double value) {
        Commands target = commands;
        if (target != null) { target.run(name, value); return; }
        // The app was closed: bring it back so the car button isn't a dead end.
        try { app.startActivity(new Intent(app, TvActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (RuntimeException ignored) { /* background launch can be refused; the user can open the app */ }
    }

    private PlaybackState state(int kind, long position, boolean next, boolean previous) {
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND
            | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID;
        if (next) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        if (previous) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        return new PlaybackState.Builder().setActions(actions)
            .setState(kind, position, kind == PlaybackState.STATE_PLAYING ? 1f : 0f, SystemClock.elapsedRealtime()).build();
    }

    /** Called on the main thread with the JSON the web player posts. */
    void update(String json) {
        JSONObject o;
        try { o = new JSONObject(json); } catch (Exception bad) { return; }
        String s = o.optString("state", "none");
        if ("none".equals(s) || "ended".equals(s)) {
            playing = false;
            session.setPlaybackState(state(PlaybackState.STATE_NONE, 0, false, false));
            session.setActive("ended".equals(s));
            if ("none".equals(s)) { session.setMetadata(null); artUrl = ""; art = null; }
            return;
        }
        String url = o.optString("art", "");
        if (!url.equals(artUrl)) { artUrl = url; art = null; fetchArt(url); }
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, o.optString("title"))
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "Strand TV")
            .putString(MediaMetadata.METADATA_KEY_ALBUM, o.optString("album"))
            .putLong(MediaMetadata.METADATA_KEY_DURATION, o.optLong("duration", -1));
        if (url.startsWith("https://")) meta.putString(MediaMetadata.METADATA_KEY_ART_URI, url);
        if (art != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ART, art);
        session.setMetadata(meta.build());
        playing = o.optBoolean("playing");
        int kind = "buffering".equals(s) || "loading".equals(s) ? PlaybackState.STATE_BUFFERING
            : playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        session.setPlaybackState(state(kind, o.optLong("position", 0), o.optBoolean("hasNext"), o.optBoolean("hasPrevious")));
        session.setActive(true);
    }

    private void fetchArt(String url) {
        if (!url.startsWith("https://")) return;
        new Thread(() -> {
            Bitmap bitmap = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) { bitmap = BitmapFactory.decodeStream(in); }
                c.disconnect();
            } catch (Exception ignored) { /* the art URI is still set */ }
            Bitmap result = bitmap;
            if (result != null) main.post(() -> {
                if (!url.equals(artUrl)) return;
                art = result;
                MediaMetadata current = session.getController().getMetadata();
                if (current != null) session.setMetadata(new MediaMetadata.Builder(current)
                    .putBitmap(MediaMetadata.METADATA_KEY_ART, result).build());
            });
        }, "strand-art").start();
    }
}
