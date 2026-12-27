<div align="center">
  <img src="static/brand/simplay-192.png" width="112" height="112" alt="SimPlay logo">
  <h1>SimPlay</h1>
  <p><strong>Driving instruments, 3D live navigation, traffic-light countdowns, and music controls on a second screen</strong></p>
  <p>For Windows, Euro Truck Simulator 2 (ETS2), and American Truck Simulator (ATS)</p>
  <p><a href="../../releases/latest"><strong>Download for Windows (v0.3.6.1)</strong></a> · <a href="CHANGELOG.md">Changelog</a> · <a href="README.md">简体中文</a> · <a href="LICENSE">0BSD</a></p>
</div>

![SimPlay dashboard showing live speed, limit, fuel and cargo on the left, with a 3D ETS2 Berlin map, blue live GPS route, traffic-light countdown HUD and mini music player on the right](docs/media/dashboard.png)

## What you can do

| Feature | What you get |
| --- | --- |
| **Driving instruments** | Live speed, speed limit, cruise control, fuel, truck/trailer/cargo damage, job cargo, remaining distance & ETA, rest timer, and toll/job payout banners. |
| **3D offline maps & live GPS route** | Auto-detects ETS2 or ATS, extracts local SCS `.scs` / `.base` map nodes with a zero-RAM binary index, and draws your active forward-only GPS route ribbon and destination pin. Supports **3D heading-up / 2D north-up** modes, **3 map themes** (SimPlay Dark / Midnight / Daylight), and buttery pan & zoom even while driving. |
| **Traffic-light & gate countdowns** | Reads open-source `ets2la_plugin` shared memory with route-corridor and elevation filtering (rejecting side-street and overpass decoys) to display real-time red/amber/green light & rail/toll gate countdowns. |
| **Car head-unit mini-navigation card** | When switching to the pure **Music** or **Settings** view, a translucent floating navigation bar appears at top-center with next-turn arrow, distance, glowing 3-lamp traffic-light ring (or speed-limit badge), and progress bar. Tap to jump straight to the map or dismiss/restore anytime. |
| **Auto environment check & 1-click installer** | Bundles MIT-licensed `scs-telemetry.dll` and `ets2la_plugin.dll` (v1.59–v1.62). Checks game folders, versions, plugins, and offline maps on startup, with one-click install/update/uninstall and streaming map download. |
| **Built-in live driving simulator** | Test every dashboard, 3D route, signal countdown, and music floating card **without launching the game**. Toggle in **Settings → Driving Simulator** (or launch `SimPlay.exe --demo`) with 4 realistic 20Hz Berlin road presets. |
| **Windows music remote & phone companion** | Displays live track info, WebGL cover-derived fluid backdrop, playback/seek controls, and per-app Windows mixer volume. Open on any LAN phone in landscape or portrait with PWA install, fullscreen, and wake lock. |

## Screenshots

### Full-Screen 3D Navigation & Traffic-Light Countdown

![Full-screen 3D navigation map with electric-blue GPS route, destination pin, top red-light countdown HUD, and bottom-left driving HUD](docs/media/map-navigation.png)

### Desktop Music Player with Floating Mini-Navigation

![Desktop full-screen music player with animated fluid backdrop, playback controls, app volume slider, and top floating turn & red-light countdown card](docs/media/music.png)

### Environment Check & One-Click Open-Source Plugin Installer

![Environment check and one-click installer modal showing detected ETS2/ATS installs, bundled MIT plugins, and offline map readiness](docs/media/setup-installer.png)

### Phone Companion (Landscape / Portrait)

<table align="center">
  <tr>
    <th>Landscape</th>
    <th>Portrait</th>
  </tr>
  <tr>
    <td align="center" valign="middle"><img src="docs/media/mobile-landscape.png" width="570" alt="Landscape phone player with top floating navigation and traffic-light card"></td>
    <td align="center" valign="middle"><img src="docs/media/mobile-portrait.png" width="184" alt="Portrait phone player with top floating navigation and traffic-light card"></td>
  </tr>
</table>

*Screenshots captured from SimPlay 0.3.6.1 using demo artwork and built-in live simulated telemetry.*

## Get started

1. **Run SimPlay:** Download `SimPlay-v0.3.6.1-Windows-x64.exe` from [Releases](../../releases/latest) and double-click it (Windows 10 / 11 x64, uses Microsoft Edge WebView2 Runtime).
2. **One-click plugin & map setup:** SimPlay checks your ETS2/ATS installs, versions, plugins, and offline maps automatically on launch. Click the top-left setup pill (or **Settings → Environment & Open-Source Plugins**) and hit **Install all missing** to install the bundled MIT `scs-telemetry.dll` & `ets2la_plugin.dll` plugins and download the offline TruckSim Maps (~171 MB; or run `Download-Offline-Maps.cmd`). Restart the game once after installing plugins.
3. **Try without launching a game (optional):** Open **Settings → Simulated Driving Test** and flip the switch (or run `SimPlay.exe --demo`) to test 4 real-road Berlin scenarios live.
4. **Connect a phone:** Connect PC and phone to the same LAN, open **Settings → LAN Companion → Certificate & Phone Setup**, install and trust the local CA certificate, then open the HTTPS companion URL.

## Highlights in v0.3.6.1

- Live in-game GPS route line & destination pin via `Local\ETS2LARoute` + pure-Python SCS `.scs`/`.base` node extractor with zero-RAM `SPND` binary cache.
- Route-aware and elevation-filtered traffic-light & gate countdown HUD and map markers.
- Car head-unit style floating mini-navigation & signal card on Music and Settings views (desktop + mobile landscape/portrait).
- Startup environment auto-check + one-click MIT plugin installer (`scs-telemetry.dll`, `ets2la_plugin.dll` v1.59–v1.62) & offline map downloader.
- Built-in 20Hz live driving simulator (4 real Berlin road scenarios + `--demo` CLI flag).
- Zero-flicker 60fps transitions (constant-width WebGL canvas with GPU clip-path + synchronized MapLibre `padding.left` glide, restored cover-flight & spring transitions with `0` redundant `map.resize()`) and fixed map pan/wheel/button zoom while following.

See [CHANGELOG.md](CHANGELOG.md) for full details.

## License & Credits

SimPlay’s original code is licensed under **0BSD (Zero-Clause BSD)**. [Read the license](LICENSE)

Third-party open-source components and map data remain under their respective licenses:
- **Telemetry & Signal/Route Plugins (MIT):** [RenCloud/scs-sdk-plugin](https://github.com/RenCloud/scs-sdk-plugin) ([license](static/plugins/scs-sdk-plugin-LICENSE.txt)) · [ETS2LA/ETS2LA](https://github.com/ETS2LA/ETS2LA) ([license](static/plugins/ets2la_plugin-LICENSE.txt))
- **Offline Maps & Rendering:** [TruckSim Maps](https://github.com/truckermudgeon/maps) ([license](static/maps/TruckSim-Maps-LICENSE.txt)) · MapLibre GL JS / PMTiles / Proj4js ([licenses](static/vendor/map/))
- **Icons:** Lucide ([license](static/LUCIDE-LICENSE.txt))
