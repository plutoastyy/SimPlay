<div align="center">
  <img src="static/brand/simplay-192.png" width="112" height="112" alt="SimPlay logo">
  <h1>SimPlay</h1>
  <p><strong>Driving instruments, offline maps, and music controls on a second screen</strong></p>
  <p>For Windows, Euro Truck Simulator 2, and American Truck Simulator</p>
  <p><a href="../../releases/latest"><strong>Download for Windows</strong></a> · <a href="README.md">简体中文</a> · <a href="LICENSE">0BSD</a></p>
</div>

![SimPlay dashboard with speed, fuel and cargo on the left, and the ETS2 map and music controls on the right](docs/media/dashboard.png)

## What you can do

| Feature | What you get |
| --- | --- |
| **Driving instruments** | See speed, speed limit, cruise speed, fuel, damage, cargo, trip time, and time until your next rest. The map displays a banner when the game reports a charge or payout. |
| **Offline maps** | SimPlay detects ETS2 or ATS and shows your truck’s position and heading. Pan or zoom the map, then tap the locate button to follow the truck again. |
| **Windows music controls** | See the current track and artwork, control playback and seek, and adjust the volume of supported players in the Windows mixer. Available controls depend on the player. |
| **Phone companion** | Open SimPlay on a phone on the same local network. Use it in landscape or portrait, add it to your home screen, and enable fullscreen or keep the screen awake on compatible browsers. |

## Screenshots

![Desktop music player with an animated artwork-derived background, playback controls, and an app volume slider](docs/media/music.png)

<table align="center">
  <tr>
    <th>Landscape</th>
    <th>Portrait</th>
  </tr>
  <tr>
    <td align="center" valign="middle"><img src="docs/media/mobile-landscape.png" width="570" alt="Landscape phone player with artwork on the left and controls on the right"></td>
    <td align="center" valign="middle"><img src="docs/media/mobile-portrait.png" width="184" alt="Portrait phone player with artwork and controls stacked vertically"></td>
  </tr>
</table>

*Screenshots show SimPlay 0.3.5 with demo music and telemetry data.*

## Get started

1. **Run SimPlay.** Download `SimPlay-v0.3.5-Windows-x64.exe` from Releases and double-click it. SimPlay runs on Windows 10 / 11 x64 and uses Microsoft Edge WebView2 Runtime. [Download the release](../../releases/latest)
2. **Connect game telemetry.** Download the 64-bit RenCloud telemetry plugin `V.1.12.1`. Place the plugin DLL in your game’s `bin/win_x64/plugins/` directory and restart the game. [Telemetry plugin](https://github.com/RenCloud/scs-sdk-plugin/releases/tag/V.1.12.1)
3. **Get the offline maps.** Run `Download-Offline-Maps.cmd` from Releases. This is a one-time download of about 171 MB. Live vehicle positioning requires both the maps and the telemetry plugin. [Get the map downloader](../../releases/latest)
4. **Connect a phone.** Put both devices on the same local network. On the PC, open **Settings → LAN companion → Certificates and phone setup** (`设置 → 局域网副屏 → 证书与手机安装`). Enter the setup address on your phone, follow the steps to install and trust the local certificate, then open the HTTPS address.

The map shows roads and vehicle position. In-game route guidance is pending.

## License

SimPlay’s original code is available under **0BSD (Zero-Clause BSD)**. Use it in personal or commercial projects, modify it, redistribute it, or include it in proprietary software. 0BSD does not require you to include a SimPlay copyright or license notice with copies. [Read the license](LICENSE)

Third-party components and data remain subject to their respective terms. Offline maps are provided by TruckSim Maps. Map rendering uses MapLibre GL JS, PMTiles, and Proj4js. Icons use Lucide. [TruckSim Maps](https://github.com/truckermudgeon/maps) · [Map component licenses](static/vendor/map/) · [Lucide license](static/LUCIDE-LICENSE.txt)
