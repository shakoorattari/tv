package com.shakoorattari.strandtv;

import android.app.Presentation;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.car.app.AppManager;
import androidx.car.app.CarAppService;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.SurfaceCallback;
import androidx.car.app.SurfaceContainer;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.model.NavigationTemplate;
import androidx.car.app.validation.HostValidator;

import java.util.Collections;

/**
 * Unofficial Android Auto video for sideloaded builds. Android Auto only gives a free drawing surface to apps in the
 * navigation category, so Strand TV registers as one and draws its player there, only while parked.
 */
public final class CarVideoService extends CarAppService {
    @NonNull @Override public HostValidator createHostValidator() {
        return new HostValidator.Builder(getApplicationContext())
            .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build();
    }

    @NonNull @Override public Session onCreateSession() {
        return new Session() {
            @NonNull @Override public Screen onCreateScreen(@NonNull Intent intent) {
                return new VideoScreen(getCarContext());
            }
        };
    }

    private static final class VideoScreen extends Screen implements SurfaceCallback {
        private final DrivingLock lock = new DrivingLock(getCarContext(), this::refresh);
        private Surface surface;
        private int width, height, dpi;
        private VirtualDisplay display;
        private Presentation presentation;

        VideoScreen(androidx.car.app.CarContext context) {
            super(context);
            context.getCarService(AppManager.class).setSurfaceCallback(this);
            getLifecycle().addObserver(new androidx.lifecycle.DefaultLifecycleObserver() {
                @Override public void onStart(@NonNull androidx.lifecycle.LifecycleOwner owner) { lock.start(); }
                @Override public void onStop(@NonNull androidx.lifecycle.LifecycleOwner owner) { lock.stop(); stopVideo(); }
            });
        }

        @NonNull @Override public Template onGetTemplate() {
            ActionStrip.Builder strip = new ActionStrip.Builder();
            if (!lock.locked()) {
                strip.addAction(button("Previous", "previous")).addAction(button("Play / Pause", "pause-toggle"))
                    .addAction(button("Next", "next"));
            } else if (!lock.hasPermission()) {
                strip.addAction(new Action.Builder().setTitle("Allow location").setOnClickListener(() ->
                    getCarContext().requestPermissions(Collections.singletonList(android.Manifest.permission.ACCESS_FINE_LOCATION),
                        (granted, rejected) -> { lock.start(); refresh(); })).build());
            } else {
                strip.addAction(Action.APP_ICON);
            }
            return new NavigationTemplate.Builder().setActionStrip(strip.build()).build();
        }

        private Action button(String title, String command) {
            return new Action.Builder().setTitle(title).setOnClickListener(() -> {
                if ("pause-toggle".equals(command)) CarSession.get(getCarContext()).command(CarSession.get(getCarContext()).isPlaying() ? "pause" : "play", 0);
                else CarSession.get(getCarContext()).command(command, 0);
            }).build();
        }

        private void refresh() {
            invalidate();
            apply();
        }

        /** Draws either the player or the parked-only message onto the car surface. */
        private void apply() {
            if (surface == null || !surface.isValid()) return;
            if (!lock.locked() && TvActivity.live() != null) startVideo();
            else {
                stopVideo();
                drawMessage(lock.locked() ? lock.reason() : "Open Strand TV on your phone, then pick a video.");
            }
        }

        private void startVideo() {
            if (presentation != null) return;
            TvActivity host = TvActivity.live();
            display = ((DisplayManager) getCarContext().getSystemService(android.content.Context.DISPLAY_SERVICE))
                .createVirtualDisplay("strand-car", width, height, dpi, surface,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION | DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY);
            if (display == null) return;
            presentation = new Presentation(getCarContext(), display.getDisplay());
            FrameLayout frame = new FrameLayout(getCarContext());
            frame.setBackgroundColor(Color.BLACK);
            host.lendBrowser(frame);
            if (DrivingLock.testBuild()) {
                TextView banner = new TextView(getCarContext());
                banner.setText("DRIVING LOCK OFF · TEST BUILD");
                banner.setTextColor(Color.WHITE);
                banner.setBackgroundColor(0xCCB00020);
                banner.setPadding(24, 8, 24, 8);
                frame.addView(banner, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END));
            }
            presentation.setContentView(frame);
            presentation.show();
        }

        private void stopVideo() {
            if (presentation == null) return;
            try { presentation.dismiss(); } catch (RuntimeException ignored) { /* already gone */ }
            presentation = null;
            TvActivity host = TvActivity.live();
            if (host != null) host.returnBrowser();
            if (display != null) { display.release(); display = null; }
        }

        private void drawMessage(String text) {
            Canvas canvas = null;
            try {
                canvas = surface.lockCanvas(null);
                canvas.drawColor(0xFF0C1417);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                paint.setColor(Color.WHITE);
                paint.setTextAlign(Paint.Align.CENTER);
                paint.setTextSize(Math.max(28f, width / 28f));
                canvas.drawText(text, width / 2f, height / 2f, paint);
            } catch (RuntimeException ignored) { /* surface was taken by the video display */ }
            finally { if (canvas != null) try { surface.unlockCanvasAndPost(canvas); } catch (RuntimeException ignored) { } }
        }

        @Override public void onSurfaceAvailable(@NonNull SurfaceContainer container) {
            surface = container.getSurface();
            width = container.getWidth();
            height = container.getHeight();
            dpi = container.getDpi();
            apply();
        }

        @Override public void onSurfaceDestroyed(@NonNull SurfaceContainer container) {
            stopVideo();
            surface = null;
        }

        @Override public void onVisibleAreaChanged(@NonNull Rect area) { }
        @Override public void onStableAreaChanged(@NonNull Rect area) { }

        // Car touches become taps in the player, which the web page treats like any touch screen.
        @Override public void onClick(float x, float y) {
            TvActivity host = TvActivity.live();
            if (presentation == null || host == null) return;
            long now = SystemClock.uptimeMillis();
            for (int action : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
                MotionEvent event = MotionEvent.obtain(now, now, action, x, y, 0);
                host.browserView().dispatchTouchEvent(event);
                event.recycle();
            }
        }
    }
}
