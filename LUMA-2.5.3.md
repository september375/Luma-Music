# Luma Music 2.5.3 for Windows

This update targets the full x64 Luma app from the **Luma windows** workflow. It uses the existing player folder. The separate Luma Native preview is unchanged.

## Update a portable installation

1. Close Luma, including its tray icon. Keep the previous installation as a backup.
2. Copy the files from the Windows update into the folder containing `luma-music.exe` and the `player` folder. Replace the matching executable. Keep `WebView2Loader.dll` beside it.
3. Start `luma-music.exe`. Open **Settings → Appearance** and check **Lightweight Windows effects**.

The Windows update contains an unsigned executable and its WebView2 loader. It requires your existing Windows audio helper files under `player`. Your saved library and settings stay in the app data directory. You can switch back by closing Luma and running the previous version.

## What changed

Lightweight Windows effects starts enabled when WebView2 reports 4 GB of memory or less, or four logical processors or fewer. You can change the setting on any Windows PC. Luma remembers your choice.

The lighter setting keeps floating controls, album colors, short transitions and synced lyrics. It uses tinted glass and edge highlights in place of live blur and lens distortion. It pauses animated artwork backgrounds, skips offscreen row rendering when possible, and reduces how often the visualizer and word highlights repaint. Briefly switching windows keeps visible covers in memory for up to 12 seconds.

For the full moving glass effect, turn off **Lightweight Windows effects**, **Performance mode** and **Battery saver**. For the fewest effects, turn on **Performance mode**.

## Build from source

Extract the source update into the root of the existing 2.5.2 project and replace matching files. Run **GitHub Actions → Luma windows → Run workflow** on the updated branch. The workflow generates a fresh portable package including the player folder. No changes to signing keys or music services are needed.

For local checks run `npm ci` and `npm test`. With Playwright and Chromium installed, run `python tests/windows_effects.py` and `python tests/windows_music.py`. Set BROWSER to the Chromium executable if needed. These tests simulate the Windows environment and media commands.
