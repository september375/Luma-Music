# Luma Music

A music player for Audius streams and local files with optional YouTube discovery. The native shell uses Tauri 2. Rust handles SQLite persistence, HTTP, cache management, API credentials, cancellation and fallback audio decoding. The custom HTML/CSS interface runs in the OS WebView. JavaScript manages the queue, playlist interactions, audio graph and view state. There is no Electron or bundled browser. The interface uses the system WebView instead of Slint widgets.

**Source release for testing.** Desktop and Android builds have not been compiled or run by the author of this package. Review the verification section before distributing.

![Desktop first launch](docs/home.png)

[Mobile first launch](docs/mobile.png) · Both are actual UI captures using a browser test harness without native APIs. The home wave is drawn locally. No music catalog or test audio is shipped.

## Updating an existing Luma repository

Extract the ZIP and merge its contents into the project root. Keep the existing app identifier and signing key to preserve local app data. The Android workflow must be at .github/workflows/android.yml. Check that GitHub shows the new Configure Android SDK and NDK step. Launch a fresh run on the updated branch. Re-running an old failed job uses its original workflow revision.

The updated workflow uses the SDK manager provided by the GitHub Ubuntu 24.04 runner. It skips installed packages, avoids the obsolete tools package and verifies the APK signature and native ABI. The Tauri CLI from package-lock.json generated compileSdk 37 and targetSdk 37. The release checkbox requires your signing secrets. Leave it unchecked for test builds.

## Search and glass updates

- Local titles, artists and albums match in any word order. Search handles Latin accents, common typos and transpositions in longer words. Playlist names and playlist contents are searchable. Library mode never submits a YouTube query. The last six successful online queries are available in the current session and can be cleared on the blank search screen.
- YouTube search keeps API relevance order and requests embeddable music videos. Durations arrive separately. Results are deduplicated by ID. A small memory cache complements SQLite. Deferred rendering combines rapid input, and image loads run in small batches.
- Glass mode uses the OS WebView backdrop filter where available, plus a simulated reflective rim, highlights and a four-by-four colour field from the current local cover. It does not use proprietary Apple components. Performance mode skips the live filter and colour field. Dark and Light remain available in Settings.
- Playback position checkpoints use a small WebView local storage entry. Cover and track data retain the existing format.

## Build on GitHub

1. Extract the archive. Commit the contents of Luma-Music at the repository root. Include the hidden .github/workflows directory and both lockfiles. Uploading the ZIP alone will not register workflows.
2. For optional YouTube features, open [Google Cloud Console](https://console.cloud.google.com/), create or select a project, enable **YouTube Data API v3** in APIs & Services → Library and create a key under Credentials. Edit the key, select **Restrict key**, choose only YouTube Data API v3 and save. Configure quota alerts. Test any additional application restrictions with your distribution.
3. In GitHub open Settings → Secrets and variables → Actions → New repository secret. Use the exact name **YOUTUBE_API_KEY**. The workflows inject it during the build. Users of that build need no setup. No secret means local playback remains available and a discovery cache miss explains how to configure the build.
4. From Actions on the default branch select **Luma windows**, **Luma linux** or **Luma android** and choose Run workflow. Each manual run uploads artifacts under the run summary. Windows and Linux also run Rust library tests. No workflow publishes a release.
5. Android runs separate aarch64 and armv7 jobs. Leave the release box unchecked for debug-signed test APKs. For release builds supply ANDROID_KEYSTORE_BASE64 (base64 of a dedicated keystore), ANDROID_STORE_PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD as Actions secrets. Check release to align, sign and verify the APKs. Back up your private signing key. Debug signatures can differ across runners. Changing signatures may require uninstalling the old app, erasing local data.

**Credential exposure.** Rust checks the runtime YOUTUBE_API_KEY first and falls back to option_env! at compile time. A compiled key can be recovered from an executable or APK. GitHub Secrets protects source history, not the distributed key. The app sends it in a Google API header, excludes it from cache keys and does not print HTTP errors or keys. Never paste a key in source, an issue, build output or a screenshot. The local environment is a plaintext configuration option. For a widely distributed app consider moving authenticated requests to your own rate-limited server. No proxy or credential vault is included.

## Local builds

Use current stable Rust via rustup, Node.js 22 with npm, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Run commands at the project root. Use npm ci with development dependencies. The CLI is pinned by package-lock.json. npm run ui regenerates dist from ui. The Rust manifest and Cargo.lock are under src-tauri.

### Windows 10 / 11 x64

Install Microsoft C++ Build Tools with Desktop development with C++, the Windows SDK, the Rust MSVC toolchain and WebView2 Evergreen Runtime. In PowerShell run

```powershell
npm ci
npm test
npm run tauri -- build --no-bundle
```

The executable is src-tauri/target/release/luma-music.exe. Place windows/Software.cmd beside it for the optional WebView2 GPU-disabled launcher. App data remains in the user profile. A portable executable still requires WebView2. For local key testing set the process environment before launching or building, e.g. $env:YOUTUBE_API_KEY = Read-Host -MaskInput on PowerShell 7. Remove it with Remove-Item Env:YOUTUBE_API_KEY afterwards.

### MX Linux Xfce, Debian and Ubuntu x64

Use a distribution with WebKitGTK 4.1 and GTK 3. For a local build on a Debian-family system with the corresponding packages available, run

```bash
sudo apt-get update
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev gstreamer1.0-plugins-good gstreamer1.0-libav
npm ci
npm test
npm run tauri -- build --no-bundle
```

For optional runtime configuration in Bash, run `read -rs YOUTUBE_API_KEY && export YOUTUBE_API_KEY` before launching. Use `unset YOUTUBE_API_KEY` when done. To develop use `npm run tauri -- dev`. For Cargo only, first run `npm run ui`, then `cargo build --release --locked --manifest-path src-tauri/Cargo.toml`.

Extract the CI archive and run ./launch or ./launch --software from its Luma directory. The archive relies on system GTK, WebKitGTK, GStreamer codecs and a compatible glibc. Older distributions may require a local build. GTK chooses X11 or Wayland. If necessary try GDK_BACKEND=x11 under X11 or XWayland. To register the desktop entry from the extracted folder with ~/.local/bin in PATH, run

```bash
install -Dm755 luma-music ~/.local/bin/luma-music
install -Dm644 icon.png ~/.local/share/icons/hicolor/512x512/apps/luma-music.png
install -Dm644 luma.desktop ~/.local/share/applications/luma-music.desktop
```

### Android

Use Java 21, Python 3, Android Studio command-line tools, Android SDK platform 37, build tools 37.0.0 and NDK 27.2.12479018. Set JAVA_HOME, ANDROID_HOME and NDK_HOME to the installations. Install any additional SDK platform requested by the generated Gradle project. Minimum SDK is 26 and a current Android System WebView is needed.

```bash
npm ci
npm run ui
rustup target add aarch64-linux-android armv7-linux-androideabi
npm run tauri -- android init --ci --skip-targets-install
python android/prepare.py
npm run tauri -- android build --ci --apk --debug --target aarch64
npm run tauri -- android build --ci --apk --debug --target armv7
```

Copy each APK from src-tauri/gen/android/app/build/outputs/apk before building the next architecture. Tauri generates Kotlin, Gradle and AndroidManifest.xml. The preparation script updates the manifest and launcher icons. No broad storage permission is requested. Native pickers grant access to user-selected files. Scoped content URIs and names depend on the document provider. For an unsigned release omit --debug, then follow the signing step in .github/workflows/android.yml.

## Listening and managing music

- Import audio with **+**. The app copies files into the WebView's IndexedDB so playback can survive a restart. Allow space for duplicates of your originals. Keep originals backed up. Audio imports are capped at 128 MiB each, and matching name and size are considered duplicates. The native picker may read a whole file before its size is known. Local metadata comes from music-metadata. The application uses embedded covers when present and a generated icon otherwise.
- MP3, WAV, FLAC, Ogg, Opus, AAC and M4A availability depends on the system decoder. The WebView plays local blobs through Web Audio. On a native unsupported-source error Symphonia attempts MP3, PCM WAV, FLAC, Vorbis or AAC/MP4 conversion up to 32 MiB of input and 96 MiB of stereo or mono PCM. This fallback needs more memory. Protected files and some AAC variants will fail.
- Select a track to use the current collection as the queue. Right-click or press the three dots for likes, queue operations, playlists or removal. Queue entries are unique. Reorder with arrows or desktop drag. In Playlists, create a list and use Edit → Set cover. Replacing or removing the image applies immediately. M3U and M3U8 import matches unique filenames already imported. Export writes UTF-8 basenames for use beside the originals. URLs and external paths are never opened by the importer.
- Click the player artwork for Now Playing. Swipe sideways there to skip. Use the waveform button to load timestamped LRC lyrics for a playing track. Select a line to seek. Space toggles playback, Ctrl+Left/Right skips, Ctrl+K searches and Escape goes back outside text fields. The previous button restarts after four seconds. Repeat cycles off, all and one. A restored session waits for Play.
- Settings includes three themes, automatic cover colours, manual accent, motion duration, scale, compact player, glass opacity and blur, five EQ bands and optional crossfade. Boosting EQ can clip. Crossfade is approximate and depends on load time. Performance mode turns off blur and transitions and prefers 144 px local thumbnails. Try it first on the i5-2400 with 4 GB RAM. GPU-disabled launchers are optional, with no Vulkan requirement in the application code.
- Metadata, settings, history and playlist references use a SQLite JSON snapshot in the OS app data directory for io.shadowshady.lumamusic. Audio and images live separately in the WebView profile. Deleting that profile can leave missing files. The library snapshot is capped at 32 MiB. The library is not encrypted. If loading fails, preserve both data locations before attempting repairs. An unreadable library disables metadata saving. Invalid preference fields fall back to defaults where possible.

## Music mode

Discover shows trending tracks from [Audius](https://docs.audius.co/). Search defaults to Music and sends queries to Audius after a 400 ms pause or on Enter. Select Library before typing for local-only search. Music needs internet access. The public endpoints used here require no additional key in testing. Catalog availability and rate limits can change.

Tap a song to stream it in Luma and queue the current results. Likes, playlists and recent plays store track metadata locally. Audio and artwork load from Audius content nodes over HTTPS. Gated songs are excluded. EQ, crossfade and M3U8 export apply to local files only.

## YouTube scope

The Videos, Artists and Playlists search tabs use the music video category, public channels or playlists. Channels can include non-artists. A channel opens its public playlists and a link to YouTube. Selecting a video pauses local audio and opens the official embedded YouTube player in Luma. Press Play if autoplay is blocked. Close the player to stop it. Open in YouTube is an explicit fallback for restrictions or error 153. Linux uses a one-request loopback page to give WebKit an HTTP referrer. The app does not download streams, strip ads, bypass restrictions or control external playback.

There is no unofficial YouTube Music client. Unofficial interfaces can change and may impose additional terms. This project has no private account access, personalized recommendations, guaranteed album catalog, synchronized YouTube history or audio-only YouTube playback. On the Videos, Artists and Playlists tabs search text goes to Google after a 400 ms pause or when you press Enter. Single-character queries require Enter while typing. Select Library before typing to search only this device. Search consumes quota. The client caches successful metadata for 30 minutes and images for seven days, with a configurable combined payload budget. Expired entries are excluded and pruned on writes. The physical SQLite file may remain larger until cache clearing. Online status reflects the OS network hint. Retry temporary errors later. For a quota error wait for reset. For denied access verify the service, key restriction and rebuild after changing a secret.

Review [search.list](https://developers.google.com/youtube/v3/docs/search/list), [videos.list](https://developers.google.com/youtube/v3/docs/videos/list), [YouTube terms](https://www.youtube.com/t/terms), [Google privacy policy](https://policies.google.com/privacy) and [developer policies](https://developers.google.com/youtube/terms/developer-policies) before public distribution. No compliance review has been completed.

## Verification and gaps

- All workflows passed actionlint. Ran python tests/android_setup.py with PyYAML and simulated SDK package lists. Tauri Android project generation and android/prepare.py ran using a temporary NDK version fixture. This checks the template and manifest only. No Android toolchain compilation or real SDK installation was performed.
- Ran tests/search_ui.py and tests/embed.py with a simulated Tauri bridge and simulated network data. These check stale responses, failure recovery, pagination, cache reuse, offline-only search and embedded-player behaviour. Use Python Playwright with Chromium installed and run each script after npm run ui.

- Ran npm test, including the UI bundle and eight model and search tests. Checked Cargo dependency resolution, rustfmt syntax, Tauri config schema and YAML parsing. Rust tests in src-tauri/src are supplied for CI.
- Ran tests/smoke.py with GPU acceleration disabled in headless Chromium at 1190×780 and 390×844. It generates a temporary tone, checks playback progress, playlist persistence, a 640 px saved cover, Light theme after reload, offline playback and the discovery error screen. This harness substitutes browser storage and file input for native IPC. To repeat, install Python Playwright and ffmpeg, run python -m playwright install chromium, npm run ui and python tests/smoke.py.
- The local benchmark took a median 72.1 ms in the previous player build and 27.0 ms here. This measures a burst of 11 input events through first layout in Chromium with the GPU disabled using 2,500 synthetic track records at 1280×1024. Each run used one warm-up and seven measurements. This excludes network latency. Reproduce with python tests/benchmark.py /path/to/previous/dist dist after npm run ui. For a hardware benchmark record five cold launches, idle CPU and working set after 60 seconds, playback CPU and peak memory with identical files in both performance modes. No target-machine CPU, RAM or frame-rate figures have been measured.
- Unverified items include native compilation, Actions, APK signing and installation, live key/invalid-key/quota handling, Rust IPC and SQLite, Symphonia, native dialogs, Media Session integration, Android back events, crossfade quality, EQ, LRC timing, OS renderer fallback and older drivers.
- There is no guaranteed gapless playback, dedicated MPRIS or Windows SMTC service, Android foreground playback service or custom notification. Media Session hooks depend on the WebView. Android can suspend or terminate playback when backgrounded. There is no runtime app-icon changer, offline YouTube playback or cloud sync. Library metadata is kept in memory and lists grow in 80-row increments without full virtualization. Use modest libraries on low-memory devices.

## Contributing

MIT for Luma code. Dependencies retain their own licenses, including Lucide (see docs/Lucide-LICENSE) and Symphonia (MPL-2.0). Review notices for distribution. Run npm test, cargo fmt --manifest-path src-tauri/Cargo.toml --check and cargo test --locked --manifest-path src-tauri/Cargo.toml --lib. Include the platform, WebView version and reproduction steps with fixes. Keep all private media, tokens and signing material out of commits.
