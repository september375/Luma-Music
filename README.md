# Luma Music
Native Rust/Slint desktop source. This is an uncompiled implementation, not a verified production release.

## Build
Install stable Rust and a C/C++ toolchain. Windows: install Visual Studio Build Tools with Desktop development with C++. Linux (Debian/Ubuntu): `sudo apt install build-essential pkg-config libasound2-dev libudev-dev libxkbcommon-dev`. Run `cargo run --release`. GitHub: upload the contents of this directory including hidden `.github`, then run Build Luma Music under Actions and download the matching artifact.

## Online music
Enable YouTube Data API v3 in your own Google Cloud project and create a restricted API key. Set `YOUTUBE_API_KEY` in your environment (PowerShell: `$env:YOUTUBE_API_KEY='your-key'`; Linux: `export YOUTUBE_API_KEY='your-key'`). Do not commit the key. Search uses official video metadata and opens the official YouTube website for playback. This is not a YouTube Music API client or native streaming engine. No audio extraction. Discover is a music video search ordered by view count, not personalized trending. Online player controls are handled by the browser.

## Local music
Import MP3, WAV, FLAC or OGG. Play tracks, queue them, like them, and use local playback controls. To create a playlist, enter its name in the text field on Playlists and click Create. To add a track, type the existing playlist name into the field without submitting search, then click +List beside the track. Open a playlist with Play. Local data is stored in the OS application data directory as JSON. Cover selection stores a path only. Software rendering is selected at build time.

## Limitations
Not compiled or runtime tested. No Android, actual blur, artwork rendering, playlist renaming, metadata tag parsing, true album/artist browsing, equalizer, crossfade, lyrics, OS media integration, authentication, artwork caching, drag and drop, mini-player, or in-app YouTube playback. Accent choice is not persisted. The UI uses a glass-inspired palette, not real glass. Search requests may complete out of order. No guarantee of Windows 10 or Sandy Bridge runtime compatibility until tested. GitHub builds produce binaries rather than installers or Linux packages. Dependencies are not lockfile-pinned except Slint; generate Cargo.lock on first successful build.

## Updated mobile build and API key
Enter your own YouTube Data API key in Settings and press Save API key. It is stored in the local library JSON in plain text, not in GitHub; do not share that file. The environment variable still overrides it. Android uses the app's internal data directory. The responsive UI uses bottom navigation on narrow windows. Android file import and cover selection are not implemented; online playback still opens the external official player, whose Android launch is unverified. Android builds are experimental and untested. The workflow attempts an ARM64/ARMv7 APK build using cargo-apk; dependency compatibility and signing/installability have not been verified. No compilation was performed. Release settings favor moderate optimization and thin LTO; no performance measurements are available.
