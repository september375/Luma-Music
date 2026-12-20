# Luma Music 2.4 · Player and navigation

## Android and full desktop app

- Press the selected bottom tab and slide across the dock. The highlight tracks your finger. Release over a tab to switch. A tap still works.
- Drag up from the mini-player to open Now Playing. Pull down from the handle or artwork to return to your previous scroll position. A quick flick also works. Tap the handle, use Android Back or press Escape to dismiss.
- Swipe the mini-player or large artwork left for next and right for previous. Each gesture skips at most one song. The seek and volume sliders remain independent.
- On a portrait phone, scroll down with a track loaded to fold the two bars into one row. Scroll up or tap the current tab to expand. Search retains the full bar.
- Choose the line above the progress bar to see synced lyrics. Word timing depends on the lyric source. Use the star to like a song and the three dots for track options.
- On a PC, click the track title or pull up from the bottom player. The wide layout puts the cover beside the controls. Performance mode and reduced motion remove the settling animation.

The full app uses the existing Tauri interface, Android audio service and desktop integrations. The Windows Glass build uses WebView2. No itch.io or website files need to be edited.

## Windows Native

Extract the portable ZIP and launch Luma-Native.exe. This is a separate unsigned Rust and Slint player. It has a separate library and uses no Chromium. Drag between the library tabs or drag the song artwork left or right to change tracks. Click the art or lyrics to enter Focus. Click Back to return. Narrow windows, short windows and Vinyl mode use compact layouts.

## Installing the source update

Extract Luma-2.4-Update-from-2.3.zip into the root of Luma Music 2.3 with paths intact. For a fresh copy, extract both numbered source ZIPs into the same directory instead. Do not omit the native/src artwork and icons. Run npm ci and npm test. The existing GitHub Actions workflows build the apps.

- **Luma android** builds an APK for each of arm64 and armv7. Leave release unchecked for debug builds. Updates installed over an existing APK require a compatible signing key.
- **Luma windows** builds the full Glass app with the Windows playback helper.
- **Luma Native** builds the separate Slint desktop edition.

Design reference – [BitChord](https://github.com/kushagrasinghx/BitChord). The gesture implementation and UI code were written for Luma. Previews use sample tracks and artwork. The gesture video shows simulated touch input at a presentation frame rate. It is not a performance benchmark. The Windows release was cross-compiled on Linux. Android device and Windows hardware tests remain outstanding.
