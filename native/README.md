# Luma Native 2.5.2 preview

Click **Luma** to open Speed dial, the gear for desktop settings and the three dots over the artwork for track actions. The play and shuffle icons beside the heading start the current list. See LUMA-2.5.2.md for the new glass effects. Lite mode skips refraction and large transitions.

Extract the Windows ZIP and start Luma-Native.exe. It uses Rust, Slint software rendering and Rodio audio. There is no Chromium, Java helper or WebView in this executable. The preview is unsigned. The native library is separate from your existing Luma library. You can keep both installations.

## Playing music

- Select **Download** from Now Playing or the three-dot menu. Completed files appear in your Music folder under Luma and in Library. The online option accepts unrestricted M4A streams up to 12 MiB. Existing files are never overwritten.
- Place audio files in your Music folder and restart, or drag files or a folder onto the executable in Explorer. Luma scans up to 100,000 tracks, five folders deep. File names in the form Artist - Title give the best display.
- Press Enter in the search field for YouTube Music tracks. Enter a query and click Albums, Artists or Playlists to search those categories. Select a row to open it. Online audio depends on the service returning a supported, unrestricted audio-only MP4/AAC stream of at most 12 MiB. It decodes from a progressively filled temporary file. Formats requiring the final index may need the whole download. Tracks that require authentication may fail.
- Lyrics load automatically during online track preparation. The request sends title, artist, album and duration when available to LRCLIB. Local tracks look for a matching .lrc file beside the audio. For example, put Sky.lrc next to Sky.mp3. Use Focus for a larger view.
- Enhanced LRC provides exact timing. Try a line like `[00:01.00]<00:01.00>Leave <00:01.50>the <00:02.00>window <00:02.50>open<00:03.00>`. With line-only LRC, Luma estimates the words within each line. The timing label identifies this fallback.
- Click EQ to cycle Flat, Bass, Voice, Bright and Warm. Sleep sets a 30-minute timer. Click again to cancel. Radio adds artist-based results when the queue runs out, subject to available matches.
- More opens Wrapped, Time Machine, follows, playlists, Luma Connect, mini player and Windows Discord settings. To add the playing track to a playlist, type the list name into Search without pressing Enter, then select More → Add to playlist. Use More → My playlists to reopen it.
- The older transfer option under More places an online track code in Search. Copy it to another device, paste in Search, then select More → Resume here. The code contains a song ID, title, artist and position. It does not include credentials.
- For Discord on Windows, open your Discord desktop client. Type your Discord application ID into Search and select More → Discord. Repeat with an empty search box to disable it. Playback sharing is opt-in.

## Compatibility and scope

The native player is a desktop preview. Its library lives in the local application data directory under LumaNative/library.json. It uses its own playlist and listening history, with UTC monthly totals. It cannot import the full app's WebView media store. Windows tray, media controls and Discord depend on the respective Windows services and apps.

The full project at the repository root retains the original Tauri app, Glass themes, imported playlists and covers, Android service, local crossfade, existing update integration and other advanced controls. It also includes automatic online lyrics with word highlighting. To opt out, turn off automatic LRCLIB lookup in Settings. The full app still uses WebView2 on Windows. The native memory measurements do not apply to that app.

## Rebuild

Use the Luma Native workflow for the Slint player or run `cargo build --release --locked --manifest-path native/Cargo.toml` from the project root. Linux builds require ALSA development files. The project shares the resolver at src-tauri/src/innertube.rs and the Windows tray icon from src-tauri/icons. Use the existing platform workflows for the full Tauri app.

For an offscreen benchmark, run the native executable with `--bench path-to-audio.mp3` and a file longer than two seconds from a writable directory. This writes native-preview.png. Linux logs resident memory from /proc/self/status. The test renders 1,000 × 680 pixels, builds 2,500 example entries, decodes two seconds of audio and paints timed lyrics. It excludes a real window compositor, network streaming, audio output device and Discord. These samples are not peak measurements.
