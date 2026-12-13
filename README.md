# Luma Music

Luma plays public YouTube Music tracks and imported local files. The Tauri 2 shell uses SQLite for library metadata and Symphonia for fallback decoding. RustyPipe handles search. On Android, InnerTubeX resolves audio tracks and Media3 ExoPlayer plays them inside Luma. Windows uses InnerTubeX Desktop and libmpv. Linux uses the Rust and WebView path.

**Source release for testing.** Desktop and Android builds have not been compiled or run by the author of this package. Review the verification section before distributing.

![Desktop first launch](docs/home.png)

[Mobile first launch](docs/mobile.png) · Both are actual UI captures using a browser test harness without native APIs. The home wave is drawn locally. No music catalog or test audio is shipped.

## Updating an existing Luma repository

Use the full source archive in a clean directory, or apply the update patch to the matching revision. Keep the app identifier and signing key to retain local data. Start a fresh workflow run after updating.

The updated workflow uses the SDK manager provided by the GitHub Ubuntu 24.04 runner. It skips installed packages, avoids the obsolete tools package and verifies the APK signature and native ABI. The Tauri CLI from package-lock.json generated compileSdk 37 and targetSdk 37. The release checkbox requires your signing secrets. Leave it unchecked for test builds.

## Search and appearance

- Local titles, artists and albums match in any word order. Search handles Latin accents, common typos and transpositions in longer words. Playlist names and playlist contents are searchable. Library mode keeps searches on the device. The last eight distinct successful online searches are saved on this device. Clear them from Search or Settings.
- Music, Artists and Playlists search YouTube Music. Open an artist or playlist to play its tracks. Load more before saving a larger collection. Save loaded songs creates a local playlist of streaming references that still need internet access.
- Glass stays the default. Choose Settings → Appearance → Studio for an opaque cream, evergreen and terracotta theme with a record sleeve design. Switching back restores the Glass settings. Loading placeholders follow the song list layout.
- Glass mode uses the OS WebView backdrop filter where available, plus a simulated reflective rim, highlights and a four-by-four colour field from the current local cover. It does not use proprietary Apple components. Performance mode skips the live filter and colour field. Dark and Light remain available in Settings.
- Playback position checkpoints use a small WebView local storage entry. Cover and track data retain the existing format.

## Build on GitHub

1. Extract the archive. Commit the contents of Luma-Music at the repository root. Include the hidden .github/workflows directory and both lockfiles. Uploading the ZIP alone will not register workflows.
2. No music API secret is required for public catalog searches and playback.
3. From Actions on the default branch select **Luma windows**, **Luma linux** or **Luma android** and choose Run workflow. Each manual run uploads artifacts under the run summary. Windows and Linux also run Rust library tests. No workflow publishes a release.
4. Android runs separate aarch64 and armv7 jobs. Leave the release box unchecked for debug-signed test APKs. For release builds supply ANDROID_KEYSTORE_BASE64 (base64 of a dedicated keystore), ANDROID_STORE_PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD as Actions secrets. Check release to align, sign and verify the APKs. Back up your private signing key. Debug signatures can differ across runners. Changing signatures may require uninstalling the old app, erasing local data.


## Local builds

Use current stable Rust via rustup, Node.js 22 with npm, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Run commands at the project root. Use npm ci with development dependencies. The CLI is pinned by package-lock.json. npm run ui regenerates dist from ui. The Rust manifest and Cargo.lock are under src-tauri.

### Windows 10 / 11 x64

For the simplest build, run **Luma windows** under GitHub Actions. Extract the complete artifact into a new folder. Keep the `player` folder beside `luma-music.exe`. The runtime is included. You do not need to install Java or mpv to use the artifact.

To build locally, install Microsoft C++ Build Tools with Desktop development with C++, the Windows SDK, the Rust MSVC toolchain, WebView2 Evergreen Runtime, JDK 21, Python 3 and 7-Zip 24.01 or newer. Set JAVA_HOME and put 7z and curl.exe on PATH. Run these commands in PowerShell with a fresh target player directory.

```powershell
npm ci
npm test
npm run tauri -- build --no-bundle
python windows/build_player.py src-tauri/target/release/player
```

The executable is src-tauri/target/release/luma-music.exe. Place windows/Software.cmd beside it for the optional WebView2 GPU-disabled launcher. App data remains in the user profile. A portable executable still requires WebView2.

### MX Linux Xfce, Debian and Ubuntu x64

Use a distribution with WebKitGTK 4.1 and GTK 3. For a local build on a Debian-family system with the corresponding packages available, run

```bash
sudo apt-get update
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev gstreamer1.0-plugins-good gstreamer1.0-libav
npm ci
npm test
npm run tauri -- build --no-bundle
```

To develop use `npm run tauri -- dev`. For Cargo only, first run `npm run ui`, then `cargo build --release --locked --manifest-path src-tauri/Cargo.toml`.

Extract the CI archive and run ./launch or ./launch --software from its Luma directory. The archive relies on system GTK, WebKitGTK, GStreamer codecs and a compatible glibc. Older distributions may require a local build. GTK chooses X11 or Wayland. If necessary try GDK_BACKEND=x11 under X11 or XWayland. To register the desktop entry from the extracted folder with ~/.local/bin in PATH, run

```bash
install -Dm755 luma-music ~/.local/bin/luma-music
install -Dm644 icon.png ~/.local/share/icons/hicolor/512x512/apps/luma-music.png
install -Dm644 luma.desktop ~/.local/share/applications/luma-music.desktop
```

### Android

Install Clang and libclang for Android QuickJS bindings. Use the NDK sysroot and ABI include path shown in .github/workflows/android.yml. Use Java 21, Python 3, Android Studio command-line tools, Android SDK platform 37, build tools 37.0.0 and NDK 27.2.12479018. Set JAVA_HOME, ANDROID_HOME and NDK_HOME to the installations. Install any additional SDK platform requested by the generated Gradle project. Minimum SDK is 26 and a current Android System WebView is needed.

```bash
npm ci
npm run ui
rustup target add aarch64-linux-android armv7-linux-androideabi
npm run tauri -- android init --ci --skip-targets-install
python android/prepare.py
npm run tauri -- android build --ci --apk --debug --target aarch64
npm run tauri -- android build --ci --apk --debug --target armv7
```

Copy each APK from src-tauri/gen/android/app/build/outputs/apk before building the next architecture. Tauri generates Kotlin, Gradle and AndroidManifest.xml. The preparation script updates the manifest and launcher icons, registers the native audio and playlist bridges, and adds the Android playback dependencies. It uses Kotlin 2.4.10, JVM target 17 and a JitPack repository limited to the InnerTubeX group. Run it after generating the Android project. No broad storage permission is requested. Native pickers grant access to user-selected files. Scoped content URIs and names depend on the document provider. For an unsigned release omit --debug, then follow the signing step in .github/workflows/android.yml.

## Listening and managing music

- Import audio with **+**. The app copies files into the WebView's IndexedDB so playback can survive a restart. Allow space for duplicates of your originals. Keep originals backed up. Audio imports are capped at 128 MiB each, and matching name and size are considered duplicates. The native picker may read a whole file before its size is known. Local metadata comes from music-metadata. The application uses embedded covers when present and a generated icon otherwise.
- MP3, WAV, FLAC, Ogg, Opus, AAC and M4A availability depends on the system decoder. The WebView plays local blobs through Web Audio. On a native unsupported-source error Symphonia attempts MP3, PCM WAV, FLAC, Vorbis or AAC/MP4 conversion up to 32 MiB of input and 96 MiB of stereo or mono PCM. This fallback needs more memory. Protected files and some AAC variants will fail.
- Select a track to use the current collection as the queue. Right-click or press the three dots for likes, queue operations, playlists or removal. Queue entries are unique. Reorder with arrows or desktop drag. In Playlists, create a list and use Edit → Set cover. Replacing or removing the image applies immediately. M3U and M3U8 import matches unique filenames already imported. Export writes UTF-8 basenames for use beside the originals. URLs and external paths are never opened by the importer.
- Click the player artwork for Now Playing. Swipe sideways there to skip. Use the waveform button to load timestamped LRC lyrics for a playing track. Select a line to seek. Space toggles playback, Ctrl+Left/Right skips, Ctrl+K searches and Escape goes back outside text fields. The previous button restarts after four seconds. Repeat cycles off, all and one. A restored session waits for Play.
- Settings includes three themes, automatic cover colours, manual accent, motion duration, scale, compact player, glass opacity and blur, five EQ bands and optional crossfade. Boosting EQ can clip. Crossfade is approximate and depends on load time. Performance mode turns off blur and transitions and prefers 144 px local thumbnails. Try it first on the i5-2400 with 4 GB RAM. GPU-disabled launchers are optional, with no Vulkan requirement in the application code.
- Metadata, settings, history and playlist references use a SQLite JSON snapshot in the OS app data directory for io.shadowshady.lumamusic. Audio and images live separately in the WebView profile. Deleting that profile can leave missing files. The library snapshot is capped at 32 MiB. The library is not encrypted. If loading fails, preserve both data locations before attempting repairs. An unreadable library disables metadata saving. Invalid preference fields fall back to defaults where possible.

## Music mode

Discover mixes up to three recent search terms or recently played artists. Refresh rotates the mix. Tap a chip to focus on one term. Clearing search history leaves listening history intact. Online search sends terms to YouTube Music after a 400 ms pause or on Enter. Discover can repeat these queries. Choose Library before typing for local-only search.

If a local track matches the title and artist, Luma plays that file first. For untagged files, open the song’s three-dot menu → Use local audio file. This imports the file and remembers the association. Unlink audio file removes the explicit association. Matching by metadata still applies.

### Android playback

On Android, the app sends a song ID to a native player. InnerTubeX v0.7.0 resolves guest audio without video, HLS or SABR. Media3 ExoPlayer 1.11.0 uses OkHttp and the resolver’s media headers. Files with known length are read in ranges of up to 1 MiB. A decoder error triggers one AAC retry. Playback is tied to the activity. Luma does not use playlist sign-in for streaming, read YouTube account cookies, or implement a separate token service. The provider may refuse tracks that need further authorization.

If the Android WebView lacks WebMessageListener support, Luma uses the desktop path. The library and both visual themes work the same way in either case. The existing Android workflow runs the preparation script. Rebuild the APK to pick up the Kotlin changes.

### Windows playback

For online tracks the Windows build starts one helper process on demand. It uses the shared guest resolver in android/MusicResolver.kt with the desktop InnerTubeX library. Only song IDs and playback controls cross the UI bridge. The native audio decoder reads compressed segments from memory, with two retries for an interrupted transfer. If playback ends early or a previously working link expires, the helper can resolve the track once more and resume around the last known time. A denied initial request or continued refusal can still prevent playback.

The Windows workflow checks dependency hashes, builds the helper and a private Java runtime, then runs an offline test using mpv with silent output. It deliberately interrupts a read around the five-second PCM offset. Playback must recover and advance beyond eleven seconds. This tests decoding and buffering independently of live catalog access and physical speakers. Local files still use the existing player.

The portable build uses [mpv x64](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210), the [Vulkan loader](https://github.com/KhronosGroup/Vulkan-Loader) required by that DLL at load time, and the JVM libraries pinned in windows/deps.lock. Video output is disabled. The player does not require a Vulkan renderer.

### Linux and WebView fallback

For online playback, Rust keeps the client profile used to resolve the song when requesting audio. Supported WebViews play as 512 KiB ranges arrive. Other WebViews buffer the compressed song before playback. The native path accepts up to 12 MiB per format and prefers lower bitrates when needed to fit. Larger streams use the direct player. If a format is unavailable, Luma can try a second compatible format. The player stops on authentication or rate-limit errors. Audio links are short-lived and are never stored in the library.

The unofficial music interface can change. A network or provider refusing audio (HTTP 403) can prevent playback even when search and playlist imports work. Google playlist permission does not grant streaming access. The player does not open an external browser or video player.

Tap a song to stream it in Luma and queue the current results. Likes, playlists and recent plays store track metadata locally. Media URLs are resolved when playback starts and are never saved to the library. Selecting an older provider track searches for its title and artist. EQ, crossfade and M3U8 export apply to local files only.

Search results stay in memory for five minutes, up to 20 pages or six in performance mode. Clearing the online cache removes those pages. Playlist imports are one-time copies. They do not sync or download audio.

## Import playlists

Open Playlists → Import playlists or use Settings.

- For a public or unlisted YouTube Music playlist, select the link option and paste the shared URL. Access depends on the playlist being readable without signing in.
- For your own playlists on Android, choose Sign in with Google and grant read-only YouTube access. Luma lists playlists exposed by the YouTube Data API for your account. Some Music collections, unavailable tracks and private videos may be missing. Credentials stay in the native authorization flow.
- For Spotify, request Account data from [Spotify privacy settings](https://www.spotify.com/account/privacy/), unzip it and select Playlist1.json or YourLibrary.json. A CSV with Track Name and Artist Name(s) also works. Select one list. Matching checks local tracks first and sends unmatched titles and artists to YouTube Music. Review the results for alternate recordings and missing tracks. No Spotify app or Spotify credentials are needed in Luma.

### One-time Android setup for the app owner

1. In [Google Cloud](https://console.cloud.google.com/), enable YouTube Data API v3. Configure Google Auth Platform branding and audience, add the scope `https://www.googleapis.com/auth/youtube.readonly` and add your Google account as a test user during testing.
2. In Clients, create an Android OAuth client with the APK's actual package name and signing certificate SHA-1. The base package is `io.shadowshady.lumamusic`. Confirm any debug suffix with `aapt dump badging app.apk`. Use Android SDK Build Tools `apksigner verify --print-certs app.apk` to get the SHA-1. A new CI debug keystore changes the fingerprint. Use stable signing for distribution and register the installed certificate.
3. Install on a device with Google Play services and an updated Android System WebView. No client secret or API key goes into source code. Google may require verification before public use. Revoke permission from your Google Account connections at any time.

## Verification

Run `npm test` to bundle the UI and run unit tests. Use Python with Playwright and Chromium to run tests/windows_music.py, tests/android_music.py, tests/innertube.py, tests/progressive.py, tests/playback_recovery.py, tests/personalized.py, tests/search_ui.py and tests/smoke.py. These tests use controlled responses and local audio fixtures. Run tests/android_setup.py with PyYAML to check SDK selection. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` with the native prerequisites installed.
Test the APK on a physical device before distributing it. Public tracks can change or become unavailable. Audio output and media controls depend on WebView support.
- There is no guaranteed gapless playback, dedicated MPRIS or Windows SMTC service, Android foreground playback service or custom notification. Media Session hooks depend on the WebView. Android can suspend or terminate playback when backgrounded. There is no runtime app-icon changer, offline streaming or cloud sync. Library metadata is kept in memory and lists grow in 80-row increments without full virtualization. Use modest libraries on low-memory devices.

## Contributing

MIT for Luma code. Dependencies retain their own licenses, including Lucide (see docs/Lucide-LICENSE) and Symphonia (MPL-2.0). Review notices for distribution. Run npm test, cargo fmt --manifest-path src-tauri/Cargo.toml --check and cargo test --locked --manifest-path src-tauri/Cargo.toml --lib. Include the platform, WebView version and reproduction steps with fixes. Keep all private media, tokens and signing material out of commits.

## InnerTube dependency

Luma source retains its MIT notice. RustyPipe 0.11.4 and [InnerTubeX v0.7.0](https://github.com/MetrolistGroup/innertubex/tree/v0.7.0) are GPL-3.0. Android also uses AndroidX Media3, Ktor and OkHttp. Distribute the combined build under GPLv3 with the corresponding source and license notices. See docs/RustyPipe-GPL-3.txt.
