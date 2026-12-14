package com.shakoorattari.strandtv;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * Decides whether video may be drawn on the car screen. Fails closed: video needs location permission and a fresh
 * GPS fix showing the phone is stationary. Only a build made with -PallowVideoWhileMoving=true skips the check,
 * and such a build labels the car screen as a test build.
 */
final class DrivingLock implements LocationListener {
    private static final float MOVING_METERS_PER_SECOND = 0.5f;
    private static final long STALE_MS = 10_000;

    private final Context app;
    private final Runnable onChange;
    private final Handler main = new Handler(Looper.getMainLooper());
    private long fixAt = -1;
    private float speed = Float.MAX_VALUE;
    private boolean lastLocked = true;
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            changed();
            main.postDelayed(this, 2000);
        }
    };

    DrivingLock(Context context, Runnable onChange) {
        this.app = context.getApplicationContext();
        this.onChange = onChange;
    }

    static boolean testBuild() { return BuildConfig.ALLOW_VIDEO_WHILE_MOVING; }

    boolean hasPermission() {
        return app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    boolean locked() {
        if (testBuild()) return false;
        if (!hasPermission()) return true;
        return fixAt < 0 || SystemClock.elapsedRealtime() - fixAt > STALE_MS || speed > MOVING_METERS_PER_SECOND;
    }

    String reason() {
        if (!hasPermission()) return "Allow location on the phone so Strand TV can tell you are parked.";
        if (fixAt < 0 || SystemClock.elapsedRealtime() - fixAt > STALE_MS) return "Waiting for a GPS fix to confirm you are parked.";
        return "Video is available only while parked.";
    }

    @SuppressWarnings("MissingPermission")
    void start() {
        stop();
        if (hasPermission()) {
            LocationManager manager = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
            try {
                if (manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, Looper.getMainLooper());
                }
            } catch (RuntimeException ignored) { /* no provider: stays locked */ }
        }
        main.postDelayed(poll, 2000);
    }

    void stop() {
        main.removeCallbacks(poll);
        LocationManager manager = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
        if (manager != null) manager.removeUpdates(this);
    }

    @Override public void onLocationChanged(Location location) {
        fixAt = SystemClock.elapsedRealtime();
        // A fix with no speed is treated as moving.
        speed = location.hasSpeed() ? location.getSpeed() : Float.MAX_VALUE;
        changed();
    }

    private void changed() {
        boolean now = locked();
        if (now != lastLocked) { lastLocked = now; onChange.run(); }
    }

    @Override public void onProviderEnabled(String provider) { start(); }
    @Override public void onProviderDisabled(String provider) { fixAt = -1; changed(); }
}
