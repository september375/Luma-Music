# Luma Music 2.3 · Intelligence & Polish

## Windows Native

Extract the entire portable ZIP and run Luma-Native.exe. This unsigned desktop preview uses Rust and Slint software rendering without Chromium. The separate Glass edition uses the platform WebView. The editions keep separate libraries. Back up LumaNative/library.json before upgrading.

- Choose **Luma DJ** for a personalized mix of up to 45 tracks. Likes, listening history, six-hour UTC time blocks and skips in the first 30 seconds influence ranking. Explore weekly and monthly mixes and Deep Cuts for artists you play less often.
- Choose **Connect** on a wide window or **Phone remote** in the Hub. Scan the QR code from your phone on the same trusted Wi-Fi. Keep connected hides the code. End link stops the session. Anyone with the link can see titles and control playback. Traffic uses unencrypted local HTTP. Avoid public networks and port forwarding. This controls playback on the PC.
- In **Sound lab**, try Automix with two local files in a predictable queue. Turn off shuffle, repeat and looping. The player estimates rhythm near track boundaries and can adjust speed by up to 8.5% during the transition. Streams and uncertain estimates use a regular crossfade. Allow at least 24 seconds before the end for preparation.
- Adjust the ten bands and one parametric peak. Width is Q multiplied by ten. Enter a preset name in Search to save it. Stereo widening is simulated. Streaming quality selects the nearest eligible AAC stream to your preferred bitrate. Service availability and the 12 MiB limit still apply.
- Save a Clip to revisit a timestamp. Check Stats for listening patterns and memory usage. Sleep fades during the final minute. Minimize to keep listening with fewer visual updates.
- Vault encrypts the selected playlist and removes its ordinary copy and version history. Audio, listening history and prior backups remain outside Vault. Keep your password safe. There is no recovery option.
- Tinted glass panels, highlights and animated color provide depth. The effects approximate glass without optical refraction. The library formats rows on demand and has a 100,000-track scan limit. That scale has not been stress-tested.

## Full Glass edition · source

The Home Hub includes configurable shortcuts, generated mixes, Clips, Stats and Memories. Try the floating dock, artist backgrounds, theme swatches, queue sidebar and fullscreen lyrics. Swipe a song row right to play next or left to like it. Radar checks followed artists for recent albums in batches and shows in-app alerts. Results depend on available catalog data.

For optional shared features run `node relay/server.mjs` on a trusted computer. The default listener is loopback port 8147. Use a private HTTPS reverse proxy for other devices. No public relay is provided. Rooms poll about every 1.8 seconds, keep 50 chat messages and support optional activity and host handoff after a 15-second absence when enabled. Names are unverified. Settings supports password-encrypted library snapshots for manual merge. Snapshots expire after 24 hours or a server restart. Local media and credentials stay on the device. This is not continuous cloud backup.

## Source and testing

Overlay the update ZIP on an unmodified 2.2 source tree, or extract both numbered parts into the same empty folder. Keep .github and other hidden paths. Build instructions are in native/README.md and the platform workflows. The Windows portable ZIP contains only the Native edition.

The Windows x64 release was cross-compiled. Native tests, JavaScript tests and browser checks ran on Linux. The offscreen Linux debug benchmark sampled 75.6 MiB idle, 77.8 MiB with 2,500 entries and 83.0 MiB with two seconds of synthetic MP3 decoding and timed lyrics. These are resident memory samples, not peak or Windows figures. Real Windows playback, phone pairing, live streaming, physical Android behavior and musical transition quality still need device testing.
