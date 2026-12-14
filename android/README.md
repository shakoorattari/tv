# Strand TV for Android TV

The launcher opens https://shakoorattari.com/tv/ in Android System WebView. Use a TV with Android 6.0 or later and an up-to-date WebView. Open the app online once to prepare offline startup. Saved direct videos are available from **Offline**. Google sign-in on Android TV requires Android 14 or later and compatible Google Play services. See the [Firebase setup guide](../docs/DEVELOPMENT.md#enable-google-profiles-and-sync). Back closes fullscreen video or a dialog, retraces navigation, then exits. External providers use an installed app when available.

After a reviewed merge to main, download strand-tv.apk using the website footer. Transfer it to a TV you own or administer, open it with the TV’s file manager, and follow the device’s installation prompts. Future release APKs use the same application ID and signing certificate.

Build locally with JDK 17, Gradle 8.9 and the Android SDK (platform 35). Run `gradle --project-dir android :app:assembleDebug` from the repository root. PR builds attach a separately signed preview package with a distinct application ID. Production signing uses the TV_KEYSTORE and TV_KEY_PASSWORD secrets on the main-only github-pages environment.


## Cars (Android Auto and Apple CarPlay)

The Android app registers a media service, so Android Auto lists Strand TV with now-playing artwork, title and play, pause, next, previous and seek controls. Test it with Google's Desktop Head Unit. Android Auto does not draw video from third-party apps, so the car plays the sound and the picture stays on the phone. Strand TV is an installable web app on iPhone and its lock-screen and Bluetooth controls work, but CarPlay lists only native iOS apps with Apple's CarPlay entitlement, and Apple does not allow video there. A CarPlay audio app would need a separate iOS project, a Mac with Xcode and an entitlement request to Apple.
