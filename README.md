<div align="center">
  <img src="static/brand/simplay-192.png" width="112" height="112" alt="SimPlay 标志">
  <h1>SimPlay</h1>
  <p><strong>把驾驶仪表、离线地图和音乐控件放在同一块副屏上</strong></p>
  <p>适用于 Windows、欧洲卡车模拟 2 和美国卡车模拟</p>
  <p><a href="../../releases/latest"><strong>下载 Windows 版</strong></a> · <a href="README.en.md">English</a> · <a href="LICENSE">0BSD</a></p>
</div>

![SimPlay 驾驶总览，左侧显示时速、限速、油量和货运信息，右侧显示欧卡地图和音乐控制](docs/media/dashboard.png)

## 主要功能

| 功能 | 你可以用它做什么 |
| --- | --- |
| **驾驶仪表** | 查看时速、限速、巡航速度、油量、车损、货物、剩余行程时间与休息倒计时。游戏上报扣费或结算时，地图上会弹出金额提醒。 |
| **离线地图** | 自动识别欧卡 2 或美卡，显示车辆位置和朝向。地图可以拖动、缩放，也能一键回到车辆并恢复跟随。 |
| **Windows 音乐遥控** | 查看当前曲目和封面，控制播放、切歌和进度，并调节支持的播放器在 Windows 音量混合器中的音量。实际可用控件取决于播放器。 |
| **手机副屏** | 通过同一局域网打开界面，横竖屏均可使用。支持添加到主屏幕，兼容的浏览器可使用全屏和屏幕常亮。 |

## 界面预览

![桌面全屏播放器，带随封面变化的流光背景、播放控件和应用音量滑杆](docs/media/music.png)

<table align="center">
  <tr>
    <th>手机横屏</th>
    <th>手机竖屏</th>
  </tr>
  <tr>
    <td align="center" valign="middle"><img src="docs/media/mobile-landscape.png" width="570" alt="手机横屏播放器，左边显示封面，右边显示播放控件"></td>
    <td align="center" valign="middle"><img src="docs/media/mobile-portrait.png" width="184" alt="手机竖屏播放器，封面和播放控件纵向排布"></td>
  </tr>
</table>

*截图取自 SimPlay 0.3.5，使用演示曲目和遥测数据。*

## 快速开始

1. **打开主程序。** 从 Releases 下载 `SimPlay-v0.3.5-Windows-x64.exe`，双击运行。支持 Windows 10 / 11 x64，使用 Microsoft Edge WebView2 Runtime。 [下载发布版](../../releases/latest)
2. **接入驾驶仪表。** 下载 RenCloud 的 64 位遥测插件 `V.1.12.1`，将插件 DLL 放进游戏安装目录的 `bin/win_x64/plugins/`，再重启游戏。 [遥测插件](https://github.com/RenCloud/scs-sdk-plugin/releases/tag/V.1.12.1)
3. **下载离线地图。** 从 Releases 下载并运行 `Download-Offline-Maps.cmd`。底图约 171 MB，只需下载一次。车辆定位需要底图和遥测插件。 [下载底图脚本](../../releases/latest)
4. **连接手机。** 手机和电脑连到同一局域网，在电脑端打开 **设置 → 局域网副屏 → 证书与手机安装**。用手机打开首次设置地址，按页面说明安装并信任证书，再用 HTTPS 进入副屏。

地图显示道路和车辆位置。游戏内规划路线尚未接入。

## 开源许可

SimPlay 的原创代码采用 **0BSD（Zero-Clause BSD）**。你可以用于个人项目或商业产品，可以修改、分享、再分发，也可以放进闭源软件。0BSD 许可无需随副本附带 SimPlay 的版权或许可声明。 [查看完整许可证](LICENSE)

第三方组件及数据沿用各自适用的条款。离线底图由 TruckSim Maps 提供，地图渲染使用 MapLibre GL JS、PMTiles 和 Proj4js，图标使用 Lucide。 [TruckSim Maps](https://github.com/truckermudgeon/maps) · [地图组件许可证](static/vendor/map/) · [Lucide 许可证](static/LUCIDE-LICENSE.txt)
