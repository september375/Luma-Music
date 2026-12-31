# Luma Music 2.6.1 for Android

## Try the preview

Install the ARM64 preview on Android 12 or later. It appears as **Luma Glass**. The preview is a debug build with its own package ID, `io.shadowshady.lumamusic.glasspreview`. It keeps its own playlists, settings and app data. Keep your existing Luma install. Import a local track with cover art into the preview to see the colors change. Removing the preview deletes its private data.

Select **Settings → Appearance → Liquid Glass** and turn on **Glasmio across the app**. Both are on by default for a fresh install. The switch reuses the previous Glasmio navigation preference. If you turned that off in an earlier build, enable it again. **Match playing artwork** controls the album colors.

## What runs on Android

- A Jetpack Compose layer uses Glasmio 0.1.7 for the album backdrop, search bar, navigation, cards, folded player, expanded transport, lyrics tools, queue, settings and dialog sheets.
- Glasmio renders interactive switches, sliders and segmented filters. Native changes go through the existing Luma handlers for volume, seeking, settings and filters.
- Tauri's WebView still draws text, icons, full-resolution covers, lyric words and scrolling track lists. The native material samples the album scene. It does not capture the WebView or apply live refraction separately to every track.
- A change of cover sends the palette and a 128-pixel JPEG preview to the local native layer. The bridge skips unchanged layouts and caps the number of visible parts at 48.
- The shared interface remains available with other themes, reduced motion, reduced transparency, performance mode, battery saving, OLED mode, missing hardware acceleration or an unavailable bridge. On short screens the navigation buttons remain in the shared UI over a native glass surface. Android 8–11 can use the separate compatibility build.

## Apply the source update

Start with the full Luma Music 2.6.0 project. Extract this update over its root, beside `package.json`, preserving the directories. It includes the earlier 2.6.0 desktop sidebar correction. No Rust playback code or Android audio services changed.

For GitHub Actions, run the existing **Luma android** workflow with the compatibility option off. The ordinary build retains the original application ID. To update an existing install, sign it with the same key as the installed version.

To reproduce the side-by-side preview with the Android build environment from the workflow, generate a fresh Android host and run the following from the project root in Bash.

```bash
npm ci
npm run tauri -- android init --ci --skip-targets-install
LUMA_PREVIEW=true python android/prepare.py
npm run tauri -- android build --ci --apk --debug --target aarch64 --config src-tauri/gen/android/luma-preview.json
```

Regenerate the Android host when changing build variants. Keep a backup of any local changes to generated native files.

## Check the UI

Run `npm test`. With Python, Playwright and Chromium installed, run `python tests/android_glass.py` and `python tests/liquid_glass.py`. The first test uses a simulated native peer. It exercises playback using silent local fixtures, artwork changes, navigation, dialogs, settings, rotation and the fallback if a response is lost.

For an on-device check, scrub a track and change volume, open Lyrics, return to the Queue and scroll Settings. Rotate the screen and switch Glasmio off and on. Confirm the controls follow your finger and the original install still opens separately. The preview has been compiled and checked as a package. Its rendering and touch behavior still need testing on Android hardware.
