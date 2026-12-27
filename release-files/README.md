# SimPlay 0.3.6.1

SimPlay 是适用于 Windows 的模拟驾驶副屏，支持《欧洲卡车模拟 2》和《美国卡车模拟》，集成实时驾驶仪表、3D 离线导航与实时 GPS 规划路线、红绿灯与道闸倒计时、音乐遥控悬浮导航以及局域网手机副屏。

## 开始使用

1. **运行主程序**：在 Windows 10 / 11（64 位）上下载并双击 `SimPlay-v0.3.6.1-Windows-x64.exe`。单文件绿色运行，依赖系统内置 Microsoft Edge WebView2 Runtime。
2. **一键安装开源插件与离线底图**：打开 SimPlay 后会自动检测欧卡 2 / 美卡目录、游戏版本与离线地图。点击主界面左上角提示胶囊（或进入 **设置 → 运行环境与开源插件安装**），点击 **「一键安装全部缺失项」** 即可自动安装内置 MIT 开源 `scs-telemetry.dll` 与 `ets2la_plugin.dll`（支持 v1.59–v1.62）并下载 TruckSim Maps 离线底图（约 171 MB，保存到 `%LOCALAPPDATA%\SimPlay\maps`，也可手动运行发布页提供的 `Download-Offline-Maps.cmd`）。安装插件后重启一次游戏即可生效。
3. **免开游戏体验模拟测试**：打开左侧 **设置 → 模拟驾驶测试（无需打开游戏）** 并打开开关（或在命令行运行 `SimPlay.exe --demo`），即可沿真实柏林道路体验 4 套 20Hz 试驾场景。
4. **连接手机副屏**：手机与电脑连至同一局域网，打开电脑 SimPlay 的 **设置 → 局域网副屏 → 证书与手机安装**，按页面引导安装并信任本地证书，再用 HTTPS 地址访问副屏（支持 iPhone Safari / Android Chrome 添加到主屏幕全屏使用）。

## 第三方组件与开源许可

SimPlay 原创代码采用 **0BSD** 许可。内置遥测与红绿灯/路线插件均来自 MIT 开源项目（[RenCloud/scs-sdk-plugin](https://github.com/RenCloud/scs-sdk-plugin) 与 [ETS2LA/ETS2LA](https://github.com/ETS2LA/ETS2LA)）；离线底图由 [TruckSim Maps](https://github.com/truckermudgeon/maps) 提供；地图渲染与图标使用 MapLibre GL JS、PMTiles、Proj4js 与 Lucide，均附带原始许可证。
