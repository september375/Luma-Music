# Luma Music 2.6.0

## Windows x64

1. Quit Luma, including its tray icon. Back up the portable app folder.
2. Extract `Luma-2.6.0-Windows-x64-Update.zip` over your full Luma 2.5.4 folder. Keep the existing `player` directory and leave `WebView2Loader.dll` beside `luma-music.exe`.
3. Launch Luma and choose **Settings → Appearance → Liquid Glass**. Leave **Match playing artwork** on for album colors.

The unsigned Windows update requires WebView2 and the audio helpers from the full GitHub Actions build. To roll back, quit Luma and restore your backup. The Windows update was cross-compiled with MinGW. The Windows workflow still builds the complete MSVC package with its audio helpers.

The wide home screen places a stack of covers next to Speed Dial. Select the stack to open the player or start the featured song. The controls, search bar and sidebar reflect the active artwork. Luma samples the cover at 48 × 48 pixels and draws the background at 448 × 336. No animation loop runs for the reflections.

For older PCs, **Lightweight glass for older PCs** keeps the colored edges and disables live refraction. A new Windows profile enables it when WebView2 reports 4 GB of memory or less or four logical processors or fewer. Your saved choice takes precedence. For the full effect, turn it off along with **Reduce transparency**, **Performance mode** and **Battery saver**. Follow your system accessibility settings if they override these options.

## Android

The Glasmio build requires Android 12 or later. The supplied APK targets ARM64 and is signed with a local debug key for testing. An existing installation signed with a different key cannot be updated in place. Use your original signing key with the workflow to preserve an existing installation. Uninstalling can erase local playlists and downloads.

The expanded bottom bar uses native Jetpack Compose with [Glasmio 0.1.7](https://github.com/NEORUAA/Glasmio). It samples a translucent layer colored from the playing cover. Android 12 and 12L use simpler glass. Android 13 and newer support Glasmio's shader refraction. The Tauri WebView continues to handle the library, player, search and lyrics.

Turn off **Settings → Appearance → Glasmio navigation** to switch back. The shared dock handles folded mode, short screens, reduced motion, low-power modes and devices without a supported bridge. Luma passes only navigation state, layout and artwork colors to the Compose bar.

## Motion

- Changing a setting squashes and releases its toggle.
- A selection slides between navigation tabs and filters.
- Loading placeholders fade as search results arrive.
- The search field unfurls on focus.
- Tapping the heart gives it a spring motion. Adding a favorite releases a ring of droplets.
- A circular wipe starts at the chosen theme. Older renderers use a lighter transition.

System reduced motion, a zero animation duration, Performance mode or Battery saver suppress these animations. Song playback and library storage use the existing code.

## Source update

Extract `Luma-2.6.0-Source-Update.zip` over the root of the 2.5.4 project. Preserve all 19 paths, including `.github/workflows/android.yml`. The update covers the full Tauri 2 app for Windows, Android and Linux. The separate Slint preview is unchanged.

Run `npm ci` and `npm test`. With Python, PyYAML, Playwright and Chromium installed, run `python tests/spatial.py`, `python tests/liquid_glass.py` and `python tests/android_setup.py`. Set `BROWSER` to the Chromium executable when necessary.

In GitHub Actions, run **Luma android** for ARM64 and ARMv7. Leave the compatibility option off for Glasmio. Select it to build the shared WebView dock for Android 8–11. The workflow prepares a fresh Android host for each edition. To sign a release, use the original project signing secrets. Run **Luma windows** for the full PC package.

Glasmio is licensed under Apache 2.0. Its dependencies retain their respective licenses. See the project's [third-party notices](https://github.com/NEORUAA/Glasmio/blob/main/THIRD_PARTY_NOTICES.md). The Glasmio icon file selection is pinned to its 0.1.7 catalog. Check the catalog before updating its version or changing tab symbols.
