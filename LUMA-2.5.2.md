# Luma Music 2.5.2

## Choose the right files

- **Upgrading the 2.5.1 source** — Extract the update ZIP into the project root, alongside package.json. Replace matching files and keep everything else. This update also contains the 2.5.1 build fix. Upload the extracted files with their folders intact.
- **Starting from scratch** — Extract both source ZIPs into the same folder. Keep the hidden .github folder. Each part contains fewer than 100 files. The update ZIP is unnecessary for a fresh build.
- **Android** — With the updated source on your branch, open GitHub Actions → Luma android → Run workflow. Choose the aarch64 artifact for ARM64 phones or armv7 for 32-bit ARM. Use your existing signing key to install over a previous release. Clearing app data or uninstalling removes local downloads.
- **Full desktop app** — Use the Luma windows or Luma linux workflow. These builds include the same Glass theme as Android.
- **Windows Native preview** — Extract the Win64 ZIP before starting Luma-Native.exe. This unsigned Slint build has its own library and fewer features than the full app. It runs without a WebView.

## Glass and movement

Choose **Settings → Appearance → Glass**. Open Library and scroll. Song rows and album colors continue behind the search field, mini player and dock. The last row can scroll above the controls. Open a track menu to see the artwork through the sheet. On mobile, press and slide across the dock to move the selection. Drag the player or a menu down to dismiss it.

Scrolling and dragging use a lighter blur. Supported WebViews restore the curved lens effect when movement stops. Other engines use a simpler translucent surface. Luma reuses small distortion maps and combines drag events into one visual update per display frame.

Page changes, tabs, track labels, artwork, buttons, menus, player gestures and lyric highlights have short transitions. System reduced motion and Luma's motion and power settings limit animation. Performance mode skips the heavier effects.

The Windows Native preview animates controls, tabs and menus separately. When a menu opens, Luma samples the app underneath once for a frosted background. Lite mode, black mode and windows larger than 1.65 million pixels skip that capture.

## Checks

Run `npm ci` and `npm test` from the project root. With Python Playwright and Chromium installed, run `python tests/glass_scroll.py`, `python tests/glass.py` and `python tests/dock.py`. The dock test also uses ffmpeg. Set BROWSER to your Chromium executable if needed. Run `cargo test --locked --manifest-path native/Cargo.toml` for Native.

The mobile preview uses demo tracks in an emulated viewport. It shows the interactions and does not measure frame rate or memory on a phone.
