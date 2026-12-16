# Luma Music 1.2

## Listening room

On desktop, open Listening room in the sidebar. On phones, open Settings → Listening → Wrapped & smart playlists.

- Wrapped ranks tracks and artists by listening time. Time Machine filters Top by year or month. New listening counts from this version onward. One play is counted after 30 seconds or half of a shorter track. Seeks and long gaps in player events can make these totals approximate.
- Luma keeps monthly totals on the device for up to 24 months and 600 tracks per month. Listening data stays in the existing library. Closing the app abruptly can lose recent progress.
- Use a track’s options menu to follow its artist. Following lists matching tracks already known to this device. Rediscover collects liked tracks outside the last 20 played. Offline shows imported audio files.
- Enable artist radio to append songs after the queue ends. It searches YouTube Music by artist and filters previously queued and recently heard songs. Repeat and shuffle take priority. Radio pauses if it cannot find more songs or the network fails.

## Playback

- In Now Playing, select Lyrics → Find on LRCLIB to send track metadata to LRCLIB, or import a local LRC. Tap a line to seek. The expand button in either view hides the navigation. Escape or Back restores it.
- Swipe across Now Playing or the footer summary to change tracks. The sleep timer is session-only. Use the desktop mini-player button to shrink the window.
- Settings includes local EQ presets and a local audio spectrum. Native streaming backends do not send PCM samples to the WebView. Performance mode disables the spectrum. Smaller device caches and deferred home requests keep startup work bounded.
- Luma Connect transfers a YouTube Music track and elapsed seconds. Copy the code from one device, paste into Connect on another, then choose Resume here. The code contains the title, artist, track ID and position. This is a manual handoff with no cloud account or remote-control server.
- The desktop tray offers Hide, Show, playback controls and Quit. Media keys use the runtime Media Session API. Discord sharing is off by default. Supply a Discord application ID and open the desktop Discord client to enable Rich Presence.
- On Android, native online playback uses a foreground service with a media notification and headset controls. The queue still belongs to the WebView. Force-closing the activity ends playback. Imported files use the WebView player.

## Building and updates

Run npm ci and npm test. For Rust tests run cargo test --locked --manifest-path src-tauri/Cargo.toml --lib on a configured desktop runner. For the mobile UI integration test, install Python Playwright and Chromium, build the UI, then run python tests/listening_ui.py. The test simulates native channels.

Use the existing Luma windows, Luma linux, or Luma android GitHub Actions workflow and select the feature branch. Android initialization must be followed by python android/prepare.py, as in the workflow. An unsigned debug APK may conflict with a differently signed installation. Back up important data before changing installations.

The default portable builds check GitHub releases and open the release page for manual installation. Disable checks in Settings. To enable signed desktop installs, build an updater-compatible distribution with LUMA_UPDATE_PUBLIC_KEY set at compile time, sign update bundles with the corresponding private key kept outside the repository, and publish the platform signatures and URLs in latest.json with the GitHub release. Installation requires a click and restarts the app. The existing portable ZIP and tar archives alone cannot enable signed updates. Android updates use the release page.
