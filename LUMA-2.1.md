# Luma 2.1 preview

## Which version to run

Extract the Win64 package and launch Luma-Native.exe. This standalone player uses Rust, Slint and Rodio. The full Glass player and Android changes are in the source package only. The two editions have independent libraries. Keep a copy of your existing library before trying preview software.

## Native desktop

Open **More**. When a row needs a value, type it into Search and click the row without pressing Enter.

- **Discover** builds a daily mix on this device from likes, recent plays, listening history and local tracks. Set discovery from 0 to 100 to favour familiar or less familiar artists. Hide a playing song or mute its artist for mixes and radio. Shuffle favours a different artist when possible. Gems requires listening dates at least 60 days old. Flow starts a local mix and enables artist radio at queue end. Match ranks by title words and artist. Mood, decade and Artist DNA use YouTube Music search. These are heuristics. They do not analyse beat, genre or timbre.
- **Sound studio** has mono, bass with a capped low-frequency boost, stereo silence skipping after 350 ms, tagged local ReplayGain, balance, track gain, output selection and per-output EQ presets. Output changes take effect on the next play. Balance and silence detection target stereo sources. The delay shifts lyrics for Bluetooth latency within ±1 second. A–B sets the start, end and clear points in three taps. Seeking depends on the decoder.
- **Desktop** offers a floating lyrics and transport window, compact player, always-on-top, borderless mode, black background, window icon, a vinyl progress marker and seeking, and bass-reactive colour. Lite reduces update frequency and meter work. Balanced uses the regular meter. Max enables reactive colour. These presets have no fixed memory caps. Windows also has one configurable global play/pause shortcut, login startup, system accent matching and pause for another active session on the default output. An active but silent audio session may also trigger pause. Startup changes the current user's Run entry only on explicit selection. Disable it before moving the executable.
- **Memories** lists UTC listening dates and tracks collected from this release onward. Wrapped and Time Machine use monthly totals. **Collections** switches personal data between Home, Gaming, Study and Relax. The audio directory and active queue stay shared. Save the whole queue under a playlist name or a future UTC date in YYYY-MM-DD format. A capsule is a date-based UI lock, without encryption. Playlist history keeps five previous track lists.
- Private listening suspends new recent entries, listening counts and Discord publishing. Playback providers, OS media controls, lyric lookups and explicit library changes can still identify tracks.
- The separate **wallpaper** folder contains an optional Wallpaper Engine web wallpaper. Import index.html in its editor with audio processing enabled. It responds to system audio from any player. It has no connection to Luma library data.

## Full Glass app and Android

Use the existing platform workflows from the source tree. The root Tauri version remains 1.2.0. The native version is 2.1.0.

- Open **Settings → Luma Studio** for appearance, sharing, private sessions and .luma exports. Home shelf headings support desktop drag and drop. Choose an installed font, sidebar width, image or video up to 32 MiB, animated cover motion, reflections or OLED. Import and export theme settings as JSON. Performance mode, battery saver and OLED suppress custom backgrounds.
- The track menu contains artwork, artist and album pins and a local library metadata editor. Original audio tags stay unchanged. Open a playlist and select **Manage** for sorting, bulk selection, sharing or restore. Version history restores track lists into copies. Local playlist cover selection is in Edit.
- .luma is a JSON metadata export. Merge restores playlists, liked tracks, follows, online titles and theme. Queue, version snapshots, local track descriptions and history are included for reference only. Audio files, images, videos, credentials and native Windows data are excluded. Local tracks require existing matching library IDs.
- Android streaming controls include an active-session widget, optional lyric lines in media metadata, headset skip reversal, connection resume, shake shuffle and a 30-minute bedtime timer. Battery saver disables shake and background motion. Android 12+ system accent applies to the notification. The experimental Android Auto browser exposes the current active phone session only. Available controls depend on the host, phone and lock-screen settings. Gallery icons use home shortcuts.

## Optional relay

Run Node 22 or newer with `node relay/server.mjs`. It binds to IPv4 loopback port 8147. Use a trusted HTTPS reverse proxy for remote clients, with access restrictions and rate limits. The browser test uses http://127.0.0.1:8147. Packaged Tauri clients require HTTPS for remote requests. The full app permits HTTPS connections to support user-supplied relay origins. No server is deployed by this package.

In **Listening party**, enter the relay origin to host or paste an entire invitation to join. A playlist can also be shared from Manage. The QR encodes the invitation URL. Copy the full URL including its fragment into Luma. Rooms accept up to 100 YouTube tracks. Members can append songs and save a copy. Each device resolves audio independently. Enable sync on the host and guests to replace their queues. Polling every 2.5 seconds corrects drift over two seconds. Network delays and missing tracks can disrupt playback.

The relay receives your nickname, up to 12 liked artists and shared track metadata. Anyone holding the invite can view the room and append tracks. Only the host has the playback key. Compatibility compares common artists with the combined set. A profile is a shareable snapshot with a song and artists. Opened profiles are saved on this device. Names are unverified. The relay stores rooms and profiles in memory for up to 24 hours, subject to restart. Private mode leaves a party. It does not retract data already sent. The relay is suitable for trusted groups and lacks production account management.

## Verification and limits

Linux offscreen native samples with a 1000 × 680 software surface were 74.0 MiB idle, 78.4 MiB with 2,500 synthetic entries and 83.7 MiB during a two-second MP3 decode through the DSP and timed lyrics. These samples exclude hardware playback, networking, a desktop compositor and peak allocations. Windows memory and Android performance are unmeasured.

The Windows binary is cross-compiled and unsigned. Windows shell behaviour, global shortcut, external devices, Wallpaper Engine, Android integration and live provider playback require hardware testing. No custom Windows taskbar thumbnail buttons, launcher-wide icon replacement, persistent social accounts, live friends feed, complete media archive restore or full car library browsing are included.
