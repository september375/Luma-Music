# Luma Music 2.5.1

## Install or build

- **Windows Native** runs without a WebView. Extract the Win64 ZIP and open `Luma-Native.exe`. This unsigned preview uses its own library. Its features differ from the full desktop app.
- **Updating the 2.5 source** takes one ZIP. Extract the update into your existing 2.5 project root, replacing the matching files. It includes the Android startup fix. Keep your other project files.
- **Fresh source** comes in two ZIPs. Extract both into the same folder. Each has fewer than 100 files. Keep the hidden `.github` folder. The project root contains `package.json`, `src-tauri`, `native` and `ui`.
- **Android** builds from the full source. In GitHub Actions select **Luma android → Run workflow**. Select the aarch64 artifact for ARM64 or armv7 for 32-bit ARM. The release option needs your signing secrets. An update over an installed app requires the same signing key. Uninstalling or clearing app data removes local downloads.
- **Full desktop** builds through **Luma windows** or **Luma linux**. **Luma Native** builds the separate Slint app. The root website is unchanged.

## What changed

Open Now Playing and tap **Lyrics** on Android. The current cover fills the page with a dark gradient under the text, even while lyrics load. Changing songs replaces it. If a song lacks artwork, Luma uses the usual theme. Tap a highlighted word to seek. Play and pause keep the lyric lines in place.

The search field and results use neutral labels. Online search, streaming, provider details in Now Playing and playlist import still work through the existing services.

Large views request artwork up to 2048 px when available. Library lists keep small thumbnails. Older local imports can recover embedded artwork when first opened. A small original cannot provide additional detail. Windows Native and Linux Native decode up to 1536 px in normal mode and 768 px in Lite mode. Lyrics update the moving highlight without repainting every word, with slower updates in battery and performance modes.

## Download songs

- In Android and full desktop, tap the **down arrow** in Now Playing or choose **Track options → Download song**. The first download saves a local track in **Library**. Its original playlist entry uses that copy for playback. Tap the cancel button during a transfer to discard it. Choose **Download a copy** on local or saved audio to open the system save dialog. **Remove from library** on the local copy deletes the offline audio. Cover storage depends on what the image host permits.
- In Native, choose **Download** in the player or in the three-dot menu. Files go to the **Luma** subfolder of your Music folder. The player adds completed files to Library. Existing files with the same name are preserved. Local copies retain the original format. Online saves use M4A.
- Online saves require a supported, unrestricted audio stream of known size up to **12 MiB**. A playable stream may have no compatible download. Sign-in, regional restrictions or a service error can prevent a transfer. Only save music you have permission to keep.

## Check the update

Run `npm ci` and `npm test` in the project root. With Python Playwright, Chromium and ffmpeg installed, run `python tests/artwork_download.py` to exercise the Android layout, cover switching, local export, neutral search, transfer cancellation, failed saves and offline replay using generated audio and simulated online responses. Run `cargo test --locked --manifest-path native/Cargo.toml` for the native player. These checks do not measure performance on a physical phone or establish live service availability.
