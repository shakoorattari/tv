# Real-device test checklist

CI proves the code compiles and the web logic passes its tests. It cannot prove any of the following, so run this list on real hardware before trusting a release, and record the Android, WebView and Android Auto versions you used.

## Android TV (remote only)
- [ ] Install from the footer download; launch from the TV home screen.
- [ ] Browse with the D-pad only: shelves, Watch later bookmark, sleep timer and parent controls are all reachable and show a visible focus.
- [ ] Play a direct file: it opens in the native player (full screen, remote play/pause/seek). Back returns to the page and the title shows paused.
- [ ] Play a YouTube video in the page player. Enter and leave full screen. Back closes the player first.
- [ ] Stop a video halfway, close the app, reopen: the video continues from where it stopped.
- [ ] Turn Wi-Fi off: videos that need the internet are dimmed and labelled; saved offline videos still play.
- [ ] Install over a previous release and confirm the update keeps library and profiles.

## Phone
- [ ] Android: install the APK (or the web app from Chrome), play with the screen off, check the lock-screen controls.
- [ ] iPhone: Add to Home Screen, play, check lock-screen title, artwork and play/pause.
- [ ] Parent controls: set a PIN, set a 30 minute limit, watch until the limit (use a short limit by editing the stored value when testing), confirm the rest screen, ask for 15 more minutes with the PIN.
- [ ] Sleep timer: 15 minutes pauses the video and shows the rest screen. "After this video" stops at the end instead of starting the next one.

## Android Auto
Use Google's Desktop Head Unit first (Android Studio SDK Manager, "Android Auto Desktop Head Unit Emulator", then Android Auto, Developer settings, Start head unit server).
- [ ] Strand TV appears under Media. Play a video on the phone: title and artwork show in the car, and play, pause, next, previous and seek work from the car.
- [ ] Sideloaded video (needs Android Auto developer mode and Unknown sources): open the Navigation entry for Strand TV. Without location permission it shows the "Allow location" message and no video.
- [ ] Grant location. With a real GPS fix and the phone stationary the video draws on the car screen and taps work.
- [ ] Move at walking pace or faster: the video must be replaced by the "Video is available only while parked" message within about ten seconds.
- [ ] Test build only (`-PallowVideoWhileMoving=true`): the red "Driving lock off" label is always visible. Never use this build on a road.

## What to write down
Device, Android version, WebView version, Android Auto version, which items failed and a screenshot or screen recording of each failure.
