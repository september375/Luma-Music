# Luma Music 2.5.4 • Liquid Glass

This release updates the full Tauri 2 app. Windows uses WebView2. Android and Linux share the frontend. The separate Slint preview and the playback engine are unchanged.

## Windows x64 portable update

1. Quit Luma, including its tray icon. Keep a backup of the existing portable folder.
2. Extract `Luma-2.5.4-Windows-x64-Update.zip` into the folder containing your existing `luma-music.exe`. Replace matching files and keep the existing `player` folder. Leave `WebView2Loader.dll` beside the executable.
3. Launch `luma-music.exe` and open **Settings → Appearance → Glass**. Enable **Match playing artwork** to follow the current cover.

This is an unsigned update for an existing full Windows installation. It needs the WebView2 runtime and the audio helpers provided by the **Luma windows** workflow. To roll back, close Luma and restore the previous portable folder.

## Choose a graphics mode

**Reduce transparency / Low-power graphics** uses a static album tint and more opaque surfaces. It skips live blur, displacement and background crossfades. It replaces the Lightweight Windows effects label and keeps your saved choice. A new Windows profile defaults to low power when the WebView reports 4 GB of memory or less, or four logical processors or fewer.

For full glass, turn off that switch, **Performance mode** and **Battery saver**. System reduced-transparency preferences and missing filter support also activate the static treatment. Reduced motion skips the crossfade. The existing glass opacity and blur sliders still apply in full mode.

## How the new UI works

- Luma samples the current cover at 48 × 48, groups similar colors and draws four overlapping radial gradients on a small canvas. A 520 ms crossfade blends the finished backgrounds. The regular app background is dimmed to 25%.
- A pre-blurred copy adds color behind the active artwork. A static grain tile softens gradient banding.
- The sidebar and header use 28 px blur by default. The player uses 20 px. The active queue, lyrics controls and dialogs use 16 px. The blur drops during scrolling. Track rows and buttons have no backdrop filters.
- Tap the speaker beside a volume slider to open Volume and Luma Connect. On short phone screens, use the existing device volume controls.
- Local art takes priority. For online covers the app can request a thumbnail from its supported artwork hosts. The image request has a 1 MiB limit and a five-second timeout. Missing, unreadable or unsupported art uses a default palette. Playback never waits for this request.

## Source update

Extract `Luma-2.5.4-Source-Update.zip` over the root of the 2.5.3 source tree, preserving the folders. It contains 18 changed or added files. Keep the other project files and workflows. To build a complete Windows package with its audio helpers, run **GitHub Actions → Luma windows → Run workflow** on the updated branch.

Run `npm ci` and `npm test` for the frontend build and unit tests. With Playwright and Chromium installed, run `python tests/liquid_glass.py`, `python tests/glass.py`, `python tests/glass_scroll.py` and `python tests/windows_effects.py`. Set `BROWSER` to a Chromium executable if needed. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` on a configured build host.
