# Strand TV for Android TV

The launcher opens https://shakoorattari.com/tv/ in Android System WebView. Use a TV with Android 6.0 or later and an up-to-date WebView. Open the app online once to prepare offline startup. Saved direct videos are available from **Offline**. Google sign-in on Android TV requires Android 14 or later and compatible Google Play services. See the [Firebase setup guide](../docs/DEVELOPMENT.md#enable-google-profiles-and-sync). Back closes fullscreen video or a dialog, retraces navigation, then exits. External providers use an installed app when available.

After a reviewed merge to main, download strand-tv.apk using the website footer. Transfer it to a TV you own or administer, open it with the TV’s file manager, and follow the device’s installation prompts. Future release APKs use the same application ID and signing certificate.

Build locally with JDK 17, Gradle 8.9 and the Android SDK (platform 35). Run `gradle --project-dir android :app:assembleDebug` from the repository root. PR builds attach a separately signed preview package with a distinct application ID. Production signing uses the TV_KEYSTORE and TV_KEY_PASSWORD secrets on the main-only github-pages environment.


## Native player for direct files

Direct https video files open in a Media3 player (`NativePlayerActivity`) with hardware decoding and remote or gamepad controls; the web player drives it and gets the position back. YouTube, Drive and videos saved for offline use stay in the page. If the native player cannot open a file, the page player gets one try before an error shows. The [real-device checklist](../docs/DEVICE-TEST.md) lists what still needs a physical TV and phone.

## Cars (Android Auto and Apple CarPlay)

The Android app registers a media service, so Android Auto lists Strand TV with now-playing artwork, title and play, pause, next, previous and seek controls. Test it with Google's Desktop Head Unit. As a media app it plays sound only; the optional video mode below draws the picture.

### Video on Android Auto (sideloaded builds only)

Android Auto only lets navigation apps draw their own picture, so Strand TV also registers as one. Open the app on the phone, pick a video, then choose Strand TV in the car. The page is drawn on the car display and car taps become screen taps. Turn on Android Auto's developer mode and Unknown sources first. This is unofficial: Google does not allow it on Play, and Google's own parked video for Android 17 and later is the supported route once it reaches your car.

Video draws only while the phone is stationary. That needs location permission (the car screen has an Allow location button) and a GPS fix, and any missing signal keeps it locked. For controlled testing, such as the Desktop Head Unit where there is no real speed, build with `gradle --project-dir android :app:assembleDebug -PallowVideoWhileMoving=true`. That build shows a red "Driving lock off · test build" label on the car screen. There is no setting in the app, and CI and release builds never set the flag.

Apple CarPlay is not supported. Strand TV is an installable web app on iPhone and its lock-screen and Bluetooth controls work, but CarPlay lists only native iOS apps with Apple's CarPlay entitlement, and Apple does not allow video there. A CarPlay audio app would need a separate iOS project, a Mac with Xcode and an entitlement request to Apple.
