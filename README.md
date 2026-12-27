<div align="center">
  <img src="static/brand/simplay-192.png" width="112" height="112" alt="SimPlay 标志">
  <h1>SimPlay</h1>
  <p><strong>把驾驶仪表、3D 实时导航、红绿灯倒计时与音乐控件放在同一块副屏上</strong></p>
  <p>适用于 Windows、欧洲卡车模拟 2（ETS2）和美国卡车模拟（ATS）</p>
  <p><a href="../../releases/latest"><strong>下载 Windows 版 (v0.3.6.1)</strong></a> · <a href="CHANGELOG.md">更新日志</a> · <a href="README.en.md">English</a> · <a href="LICENSE">0BSD</a></p>
</div>

![SimPlay 驾驶总览，左侧显示车速、限速、油量与货运信息，右侧显示 3D 离线导航地图、蓝色 GPS 规划路线、红绿灯倒计时与底部迷你播放器](docs/media/dashboard.png)

## 主要功能

| 功能 | 你可以用它做什么 |
| --- | --- |
| **驾驶仪表** | 实时显示车速、限速、定速巡航、油量、车损、挂车损伤、货损、货物信息、剩余里程/时间与休息倒计时；收费站扣费与运单结算时自动弹出金额提醒。 |
| **3D 离线导航与实时 GPS 路线** | 自动识别欧卡 2 / 美卡，内置纯 Python SCS 地图节点解析与零内存缓存，实时接入游戏内规划路线并向前绘制电光蓝导航路径与目的地红针；支持 **3D 车头朝上 / 2D 正北** 双视角、**3 套配色主题**（SimPlay 暗夜 / 午夜导航 / 日间浅色）以及跟车/自由视图下的丝滑拖拽与滚轮缩放。 |
| **红绿灯与道闸倒计时** | 读取开源 `ets2la_plugin` 共享内存，结合当前 GPS 路线走廊与高程高度差精准过滤侧路与高架桥干扰灯，提供红/红黄/绿/黄灯及铁路/收费站道闸的实时倒计时 HUD 与地图光点。 |
| **车载悬浮导航小窗** | 切到纯净 **音乐** 或 **设置** 界面时，顶部自动浮现车载风格半透明悬浮条，实时展示下一转向箭头、剩余距离、发光三灯倒计时环（无红绿灯时自动切换限速圆标）与行程进度条；支持一键收起/恢复，点击卡片直达全屏地图。 |
| **环境自检与一键安装插件** | 内置 MIT 开源遥测插件（`scs-telemetry.dll`）与红绿灯/路线扩展插件（`ets2la_plugin.dll`，支持 v1.59–v1.62）。每次启动自动检测游戏目录、游戏版本与离线地图，主界面一键安装、更新、卸载插件或下载离线矢量底图。 |
| **内置实景模拟驾驶测试** | 无需打开游戏也能测试！在 **设置 → 模拟驾驶测试** 中一键开启（或运行 `SimPlay.exe --demo`），内置 4 套基于真实柏林道路的 20Hz 试驾场景，可完整体验导航路线、红绿灯停车起步、高架干扰过滤与音乐悬浮导航。 |
| **Windows 音乐遥控与手机副屏** | 显示当前曲目与动态封面流光背景，支持播放/切歌/进度控制与独立应用音量调节；局域网手机横竖屏浏览器均可访问，支持添加到主屏幕（PWA）、全屏与屏幕常亮。 |

## 界面预览

### 全屏 3D 导航与红绿灯倒计时

![全屏 3D 导航视图，展示柏林道路矢量底图、电光蓝 GPS 规划路线、目的地红针、顶部红绿灯倒计时 HUD 与左下驾驶速览](docs/media/map-navigation.png)

### 全屏音乐与车载悬浮导航小窗

![桌面全屏音乐播放器，带随封面变化的流光背景、播放控件、应用音量滑杆以及顶部悬浮转向与红绿灯倒计时卡片](docs/media/music.png)

### 运行环境自检与开源插件一键安装

![运行环境检查与一键安装弹窗，自动识别欧卡 2 与美卡目录及版本号，一键管理 MIT 开源插件与 TruckSim Maps 离线地图](docs/media/setup-installer.png)

### 手机局域网副屏（横屏 / 竖屏）

<table align="center">
  <tr>
    <th>手机横屏</th>
    <th>手机竖屏</th>
  </tr>
  <tr>
    <td align="center" valign="middle"><img src="docs/media/mobile-landscape.png" width="570" alt="手机横屏播放器与顶部悬浮导航红绿灯卡片"></td>
    <td align="center" valign="middle"><img src="docs/media/mobile-portrait.png" width="184" alt="手机竖屏播放器与顶部悬浮导航红绿灯卡片"></td>
  </tr>
</table>

*以上截图取自 SimPlay 0.3.6.1，使用演示曲目与内置实景模拟遥测数据。*

## 快速开始

1. **运行主程序**：从 [Releases](../../releases/latest) 下载 `SimPlay-v0.3.6.1-Windows-x64.exe` 直接双击运行（支持 Windows 10 / 11 x64，使用系统内置 Microsoft Edge WebView2 Runtime）。
2. **一键安装插件与离线底图**：启动后 SimPlay 会自动检查欧卡 2 / 美卡安装目录、游戏版本与离线地图。点击主界面左上角提示胶囊（或进入 **设置 → 运行环境与开源插件安装**），点击 **「一键安装全部缺失项」** 即可自动部署 MIT 开源 `scs-telemetry.dll`、`ets2la_plugin.dll` 并下载 TruckSim Maps 离线底图（约 171 MB，也可运行发布页的 `Download-Offline-Maps.cmd`）。安装插件后重启一次游戏即可生效。
3. **不开游戏先体验（可选）**：打开左侧 **设置 → 模拟驾驶测试（无需打开游戏）**，打开开关即可沿真实柏林道路实时试驾，也可直接在命令行运行 `SimPlay.exe --demo`。
4. **连接手机副屏**：手机与电脑连到同一局域网，在电脑端打开 **设置 → 局域网副屏 → 证书与手机安装**，按页面引导安装并信任本地证书后，通过 HTTPS 地址打开并可添加到主屏幕。

## 最近更新（v0.3.6.1）

- **新增游戏内实时 GPS 规划路线与目的地红针**：接入 `Local\ETS2LARoute` 共享内存与纯 Python SCS `.scs`/`.base` 地图节点解析器，自动构建高速二进制节点索引（零常驻内存），仅向前绘制蓝色路线并随行车实时裁剪。
- **新增路线级红绿灯与道闸倒计时 HUD**：过滤侧路与高架桥干扰灯，提供红/红黄/绿/黄灯及道闸倒计时卡片与地图实时光点。
- **新增车载风格悬浮导航与红绿灯小窗**：在纯净音乐与设置视图（含桌面与手机横竖屏）顶部自动浮现，支持点击直达地图与一键收起/恢复。
- **新增运行环境自检与 MIT 开源插件一键安装器**：内置 `scs-telemetry.dll` 与 `ets2la_plugin.dll`（1.59–1.62），支持游戏路径自动识别、版本匹配、插件更新卸载与离线地图流式下载。
- **新增内置实景模拟驾驶测试模式**：提供 4 套真实柏林道路场景与 `--demo` 启动参数，默认关闭不干扰真实游戏。
- **重构切页动画与地图交互**：采用恒定全宽 WebGL 画布 + GPU 裁剪与相机 `padding.left` 同步缓动，完整保留首页↔地图滑移、封面飞跃与页面浮现动效且实现全切页 `0` 次多余 `map.resize()`，并彻底修复行驶中地图拖拽与滚轮/`+`/`-` 缩放被打断或回弹的问题。

完整更新记录请参阅 [CHANGELOG.md](CHANGELOG.md)。

## 开源许可与致谢

SimPlay 的原创代码采用 **0BSD（Zero-Clause BSD）** 许可，可用于个人或商业项目，支持自由修改、分享与再分发。 [查看完整许可证](LICENSE)

第三方开源组件与数据沿用各自许可证：
- **遥测与路线/红绿灯开源插件（MIT）**：[RenCloud/scs-sdk-plugin](https://github.com/RenCloud/scs-sdk-plugin)（[许可证](static/plugins/scs-sdk-plugin-LICENSE.txt)） · [ETS2LA/ETS2LA](https://github.com/ETS2LA/ETS2LA)（[许可证](static/plugins/ets2la_plugin-LICENSE.txt)）
- **离线底图与地图渲染**：[TruckSim Maps](https://github.com/truckermudgeon/maps)（[许可证](static/maps/TruckSim-Maps-LICENSE.txt)） · MapLibre GL JS / PMTiles / Proj4js（[组件许可证](static/vendor/map/)）
- **图标**：Lucide（[许可证](static/LUCIDE-LICENSE.txt)）
