package com.shakoorattari.strandtv;

import android.os.Bundle;
import android.os.Process;
import android.service.media.MediaBrowserService;
import android.media.MediaDescription;
import android.media.browse.MediaBrowser;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** Lets Android Auto list Strand TV as a media app and show its now-playing screen and controls. */
public final class AutoService extends MediaBrowserService {
    private static final String ROOT = "strand-root";
    private static final Set<String> TRUSTED = new HashSet<>(Arrays.asList(
        "com.google.android.projection.gearhead", "com.google.android.autosimulator",
        "com.google.android.googlequicksearchbox", "com.google.android.carassistant", "android"));

    @Override public void onCreate() {
        super.onCreate();
        setSessionToken(CarSession.get(this).token());
    }

    @Override public BrowserRoot onGetRoot(String client, int uid, Bundle hints) {
        boolean ok = uid == Process.myUid() || uid == Process.SYSTEM_UID || TRUSTED.contains(client);
        return ok ? new BrowserRoot(ROOT, null) : null;
    }

    @Override public void onLoadChildren(String parent, Result<java.util.List<MediaBrowser.MediaItem>> result) {
        // The library is browsed on the phone; the car gets one entry that resumes playback.
        MediaDescription resume = new MediaDescription.Builder().setMediaId("resume").setTitle("Resume Strand TV")
            .setSubtitle("Audio plays here. Video stays on your phone.").build();
        result.sendResult(ROOT.equals(parent)
            ? Collections.singletonList(new MediaBrowser.MediaItem(resume, MediaBrowser.MediaItem.FLAG_PLAYABLE))
            : Collections.emptyList());
    }
}
