# Luma Music 2.5 · Glass and motion

## Choose a build

- **Windows Native** — extract the portable ZIP and run `Luma-Native.exe`. This unsigned 64-bit Rust and Slint edition has its own library and settings. It runs without Chromium.
- **Android and full desktop** — the Tauri app retains the existing playback services, library and lyrics. Windows uses WebView2. Android uses the system WebView. The files for these editions are source code.
- **Update from 2.4** — extract the update ZIP at the root of the 2.4 project and replace matching files. The ZIP contains the changed paths and the font used by the app. Keep the existing source and build workflows.
- **New checkout** — extract both numbered source ZIPs into the same folder. Each contains fewer than 100 files. For GitHub's upload screen, upload the extracted contents in two batches, preserving the folder structure and the hidden `.github` directory.

Run `npm ci` and `npm test` from the project root. The interface lives in `ui/`. The root website is separate. Choose **Luma android**, **Luma windows** or **Luma linux** in GitHub Actions to build the full app. Choose **Luma Native** for the separate software-rendered player. There is no need to upload your audio or library.

## Android and full desktop

1. Select **Glass** in Settings. The rounded lens samples the backdrop on compatible WebViews. Refraction sits underneath navigation labels. Unsupported renderers use a frosted fallback. Performance mode disables the distortion maps and spring motion. System reduced motion also skips the player and sheet springs.
2. On a phone, hold a bottom tab, slide across the dock, and release on another tab. Drag up from the song bar to expand the player. Pull down on the grip or artwork to collapse it. Swipe the bar or artwork sideways to change tracks. Tap the selected tab to unfold the dock after scrolling.
3. Home builds Speed dial from your recent plays, likes, local songs and queue. Available filters depend on your library. Search offers a top match with play and enqueue controls. Library includes quick links and a playlist shelf.
4. Open an artist or album for the new artwork header and playback controls. YouTube Music artist artwork falls back to a release when a portrait is unavailable. Local artists use a cover from the library. Shuffle uses the loaded songs.
5. Open a track's three-dot menu. On a phone, drag down from the handle to dismiss. On a larger screen, click outside or press Escape. Use **Search settings** to narrow the grouped preferences.

## Windows Native

Click the Luma name to open Speed dial and the gear to open desktop settings. Drag between tabs to browse the library, likes, recent plays, queue and more. Type a query and press Enter or choose Albums, Artists or Playlists. Open a result and use the play or shuffle button beside its heading. Click the three dots on the large artwork to open track actions.

The native player samples each cover once to tint the dock. It uses a separate software-rendered two-pane layout with an artwork transition, rounded controls and a spring-style slide. Lite mode skips the extra cover effect. The native version has no live backdrop refraction and its menus and screen layouts differ from the Tauri app.

## Design and testing

The visual reference was [BitChord](https://github.com/kushagrasinghx/BitChord). Luma uses its own gesture and rendering code. Font metrics, motion and compositing vary by platform. The full app uses a locally available system face or the bundled Manrope fallback. Google Material Icons Round were adapted as inline paths and a native icon sheet. See `Manrope-LICENSE` and `docs/Material-Icons-LICENSE.txt` in the source.

The native headless Linux run used the software renderer at 1000 × 680, 2,500 sample entries, a tagged MP3 and timed lyrics. Its resident memory samples were about 78 MiB idle, 80 MiB after populating the list and 88 MiB during the decode and lyrics test. These samples do not establish a peak memory limit or predict Windows or Android memory use.

The mobile and desktop captures use sample audio in a test harness. They demonstrate the app interface and gestures. The video is a sequence of captured frames at 25 fps and does not measure real-device frame rate. The Windows executable was cross-compiled. Real Windows and Android hardware were unavailable for this build.
