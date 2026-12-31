(() => {
  'use strict';

  const LANG_KEY = 'simplay_lang';
  const UNITS_KEY = 'simplay_units';

  const dict = {
    zh: {
      'nav.home': '首页',
      'nav.map': '地图',
      'nav.music': '音乐',
      'nav.settings': '设置',
      'conn.connecting': '正在连接',
      'conn.online': '本地服务已连接',
      'conn.offline': '本地服务未连接',
      'game.ets2': '欧卡 2',
      'game.ats': '美卡',
      'game.both': '欧卡 2 / 美卡',
      'card.vehicle': '车辆状态',
      'card.job': '货物与行程',
      'card.remaining': '剩余',
      'card.no_job': '当前无运单',
      'card.empty_disconnected': '游戏未连接',
      'card.empty_waiting': '等待驾驶数据',
      'card.empty_unsupported': '遥测插件版本不兼容',
      'card.empty_offline': 'SimPlay 已断开',
      'card.simulated': '模拟测试',
      'card.paused': '已暂停',
      'card.rest_prefix': '距休息 ',
      'card.rest_overdue': '已超时 ',
      'card.eta_prefix': '预计 ',
      'card.eta_suffix': ' 到达',
      'card.fuel_low_route': '油量不足以到达终点',
      'ind.blinker_left': '左转向灯',
      'ind.blinker_right': '右转向灯',
      'ind.beam_low': '近光灯',
      'ind.beam_high': '远光灯',
      'ind.retarder': '缓速器',
      'ind.motor_brake': '发动机制动',
      'ind.park_brake': '手刹已拉',
      'ind.air_warning': '气压过低警告',
      'event.tollgate': '收费站扣费',
      'event.fined': '违章罚款',
      'event.delivered': '交货结算',
      'event.cancelled': '取消订单违约金',
      'event.ferry': '渡轮扣费',
      'event.train': '铁路运输扣费',
      'signal.red': '前方红灯',
      'signal.orange_to_red': '即将变红',
      'signal.orange_to_green': '即将变绿',
      'signal.green': '绿灯通行',
      'signal.sleep': '黄灯闪烁',
      'signal.closed': '道闸已关',
      'signal.closing': '道闸关闭中',
      'signal.opening': '道闸开启中',
      'signal.open': '道闸已开',
      'signal.gate_short': '道闸',
      'signal.at_intersection': '路口前方',
      'signal.ahead_prefix': '前方 ',
      'signal.status_off': '已关闭红绿灯与道闸倒计时提示',
      'signal.status_active': '已接入 ETS2LA 开源信号源 · 实时感知中',
      'signal.status_waiting': '等待扩展插件（可在上方「运行环境与开源插件安装」一键安装 ets2la_plugin.dll，支持 1.59–1.62）',
      'mini.nav': '导航',
      'mini.arriving': '即将到达',
      'mini.limit': '限速',
      'mini.open_map': '点击切换到地图导航',
      'mini.hide': '隐藏导航浮窗',
      'mini.restore': '显示悬浮导航小窗',
      'map.loading': '正在加载游戏地图',
      'map.open_via_app': '请通过 SimPlay 打开离线地图',
      'map.load_failed': '离线地图未能加载',
      'map.missing': '离线地图未安装或无法读取',
      'map.status_disconnected': '游戏未连接',
      'map.status_mismatch': '当前地图与游戏不同',
      'map.status_waiting': '等待车辆位置',
      'map.zoom_in': '放大',
      'map.zoom_out': '缩小',
      'map.cam_nav': '导航视角（车头朝上 · 3D）',
      'map.cam_north': '正北视角（2D 平面）',
      'map.follow': '回到车辆并跟随',
      'map.dest_default': '导航目的地',
      'music.now_playing': '正在播放',
      'music.idle': '暂无播放',
      'music.unavailable': 'Windows 媒体暂不可用',
      'music.starting': '正在连接',
      'music.offline': '服务已断开',
      'music.play': '播放',
      'music.pause': '暂停',
      'music.prev': '上一首',
      'music.next': '下一首',
      'music.shuffle': '随机播放',
      'music.repeat_off': '循环关闭',
      'music.repeat_list': '列表循环',
      'music.repeat_track': '单曲循环',
      'music.app_volume': '应用音量',
      'music.vol_browser_unsupported': '暂不支持单独调节浏览器音量',
      'music.vol_no_session': '未找到当前播放器的音频会话',
      'music.open_full': '打开全屏音乐',
      'music.settings': '音乐设置',
      'settings.title': '设置',
      'settings.language': '界面语言',
      'settings.language_desc': '切换仪表、导航与设置界面的显示语言',
      'settings.units': '速度与里程单位',
      'settings.units_desc': '自动模式：欧卡 2 使用公制（km/h · L），美卡使用英制（mph · gal）',
      'settings.units_auto': '跟随游戏自动切换',
      'settings.units_metric': '公制（km/h · km · L）',
      'settings.units_imperial': '英制（mph · mi · gal）',
      'settings.fullscreen': '屏幕显示',
      'settings.fullscreen_enter': '进入全屏',
      'settings.fullscreen_exit': '退出全屏',
      'settings.on_top': '窗口置顶显示',
      'settings.on_top_desc': '将 SimPlay 保持在其他窗口最前方，适合单屏小窗或悬浮副屏',
      'settings.relay_title': '外置设备纯推送模式（省资源）',
      'settings.relay_desc': '彻底关闭本机地图与流光 WebGL 渲染，仅向手机、平板或外置副屏推送实时数据，大幅降低本机 CPU/GPU 占用',
      'settings.relay_enter': '进入纯推送模式',
      'settings.relay_autostart': '启动时默认进入纯推送模式',
      'settings.relay_autostart_desc': '专为长期使用手机/平板副屏设计，开机启动时不加载本机 WebGL 地图',
      'relay.badge': '纯推送模式 · 本机渲染已关闭',
      'relay.title': 'SimPlay 外置副屏推送端',
      'relay.subtitle': '本机已释放地图与流光 WebGL 显存；无外置设备在线时后台自动降频休眠，最大化保留游戏帧率。',
      'relay.exit': '恢复完整界面',
      'relay.devices_label': '已连接外置设备',
      'relay.devices_none': '0 台（等待手机或外置副屏接入）',
      'relay.devices_count': '{count} 台在线',
      'relay.game_label': '游戏数据源',
      'relay.address_label': '局域网推送地址',
      'relay.cli_tip': '进阶提示：命令行运行 SimPlay.exe --headless 可完全不创建窗口进程，纯后台推送。',
      'toast.relay_on': '已切换至外置设备纯推送模式，本机渲染已关闭',
      'toast.relay_off': '已恢复本机完整界面',
      'settings.setup_title': '运行环境与开源插件安装',
      'settings.setup_summary': '每次启动自动检查游戏插件与离线地图',
      'settings.setup_btn': '检查与安装',
      'settings.sim_title': '模拟驾驶测试（无需打开游戏）',
      'settings.sim_desc_off': '沿真实柏林道路模拟行车、GPS 路线、红绿灯倒计时与音乐悬浮导航',
      'settings.sim_desc_on': '模拟驾驶运行中 · 切回首页、地图或音乐界面即可实时预览效果',
      'settings.sim_full': '综合路线试驾',
      'settings.sim_signal': '路口红绿灯倒计时',
      'settings.sim_highway': '高速巡航（无红绿灯）',
      'settings.sim_night': '夜间高速（自动暗夜+超速）',
      'settings.sim_free': '无导航自由驾驶',
      'settings.map_game': '游戏地图',
      'settings.map_game_auto': '自动识别',
      'settings.map_theme': '地图配色',
      'settings.map_theme_desc': '自动日夜模式会跟随车辆大灯或游戏内昼夜时间自动切换浅色/暗夜地图',
      'settings.theme_auto': '自动日夜（随车灯/时间）',
      'settings.theme_simplay': 'SimPlay 暗夜',
      'settings.theme_midnight': '午夜导航',
      'settings.theme_daylight': '日间浅色',
      'settings.speed_alert': '超速呼吸提醒',
      'settings.speed_alert_desc': '车速超出当前限速 5 km/h（或 3 mph）时，限速圆标亮起红色脉冲提示',
      'settings.signal_title': '红绿灯与道闸倒计时',
      'settings.signal_source_link': '查看开源插件源码 (ETS2LA · MIT)',
      'settings.fluid_title': '封面流光',
      'settings.fluid_best': '极致',
      'settings.fluid_eco': '省电',
      'settings.fluid_static': '静态',
      'settings.vol_restore': '退出时恢复播放器音量',
      'settings.vol_restore_desc': '恢复本次调节前的音量。关闭后，退出时会提示手动调回。',
      'settings.lan_title': '局域网副屏',
      'settings.lan_setup_link': '证书与手机安装',
      'settings.lan_copy': '复制地址',
      'settings.lan_qr': '扫码连接',
      'settings.lan_qr_setup': '首次配对（证书安装）',
      'settings.lan_qr_direct': '已装证书（HTTPS 直连）',
      'settings.lan_qr_hint_setup': '首次使用请用手机相机扫码安装并信任本地证书',
      'settings.lan_qr_hint_direct': '手机已信任证书后，扫码直接打开加密副屏',
      'settings.fw_checking': '正在检查 Windows 防火墙状态…',
      'settings.fw_allowed': 'Windows 防火墙已放行端口 {http} / {https}',
      'settings.fw_blocked': '尚未检测到 SimPlay 防火墙放行规则（手机若无法连接请点击一键放行）',
      'settings.fw_allow_btn': '一键放行防火墙',
      'settings.fw_allowing': '正在请求放行…',
      'settings.awake_title': '保持屏幕常亮',
      'settings.awake_status': '正在申请常亮',
      'settings.pixel_shift_title': 'OLED 像素位移',
      'settings.pixel_shift_status': '等待常亮',
      'toast.copied': '已复制地址',
      'toast.copy_failed': '未能复制副屏地址',
      'toast.timeout': '播放器响应超时',
      'toast.cmd_failed': '播放器未执行此操作',
      'toast.sim_on': '已开启模拟驾驶测试',
      'toast.sim_off': '已关闭模拟驾驶，恢复真实游戏数据',
      'toast.sim_switched': '已切换模拟场景',
      'toast.sim_failed': '切换模拟驾驶模式失败',
      'toast.ontop_on': '已开启窗口置顶',
      'toast.ontop_off': '已关闭窗口置顶',
      'toast.ontop_failed': '无法更改窗口置顶状态',
      'toast.fw_ok': '已添加 Windows 防火墙放行规则',
      'toast.fw_cancelled': '已取消防火墙授权',
      'toast.fw_failed': '添加防火墙规则失败',
      'weekday': ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
      'unit.m': '米',
      'unit.km': '公里',
      'unit.ft': '英尺',
      'unit.mi': '英里',
      'unit.m_short': 'm',
      'unit.ft_short': 'ft',
    },
    en: {
      'nav.home': 'Dashboard',
      'nav.map': 'Map',
      'nav.music': 'Music',
      'nav.settings': 'Settings',
      'conn.connecting': 'Connecting',
      'conn.online': 'Local service connected',
      'conn.offline': 'Local service disconnected',
      'game.ets2': 'ETS2',
      'game.ats': 'ATS',
      'game.both': 'ETS2 / ATS',
      'card.vehicle': 'Vehicle',
      'card.job': 'Cargo & Trip',
      'card.remaining': 'ETA',
      'card.no_job': 'No Active Job',
      'card.empty_disconnected': 'Game Disconnected',
      'card.empty_waiting': 'Waiting for Telemetry',
      'card.empty_unsupported': 'Unsupported Plugin Version',
      'card.empty_offline': 'SimPlay Offline',
      'card.simulated': 'Demo',
      'card.paused': 'Paused',
      'card.rest_prefix': 'Rest in ',
      'card.rest_overdue': 'Overdue ',
      'card.eta_prefix': 'Arr ',
      'card.eta_suffix': '',
      'card.fuel_low_route': 'Fuel range below trip distance',
      'ind.blinker_left': 'Left Turn Signal',
      'ind.blinker_right': 'Right Turn Signal',
      'ind.beam_low': 'Low Beam',
      'ind.beam_high': 'High Beam',
      'ind.retarder': 'Retarder',
      'ind.motor_brake': 'Engine Brake',
      'ind.park_brake': 'Parking Brake',
      'ind.air_warning': 'Low Air Pressure Warning',
      'event.tollgate': 'Tollgate',
      'event.fined': 'Traffic Fine',
      'event.delivered': 'Job Delivered',
      'event.cancelled': 'Job Cancelled',
      'event.ferry': 'Ferry',
      'event.train': 'Train',
      'signal.red': 'Red Light',
      'signal.orange_to_red': 'Turning Red',
      'signal.orange_to_green': 'Turning Green',
      'signal.green': 'Green Light',
      'signal.sleep': 'Flashing Amber',
      'signal.closed': 'Gate Closed',
      'signal.closing': 'Gate Closing',
      'signal.opening': 'Gate Opening',
      'signal.open': 'Gate Open',
      'signal.gate_short': 'Gate',
      'signal.at_intersection': 'At intersection',
      'signal.ahead_prefix': 'Ahead ',
      'signal.status_off': 'Traffic light & gate countdown disabled',
      'signal.status_active': 'ETS2LA open-source signal feed active',
      'signal.status_waiting': 'Waiting for ets2la_plugin.dll (install via Environment & Plugins above, supports 1.59–1.62)',
      'mini.nav': 'Nav',
      'mini.arriving': 'Arriving soon',
      'mini.limit': 'Limit',
      'mini.open_map': 'Tap to open full-screen map',
      'mini.hide': 'Hide floating nav',
      'mini.restore': 'Show floating nav',
      'map.loading': 'Loading offline map',
      'map.open_via_app': 'Open offline map via SimPlay',
      'map.load_failed': 'Failed to load offline map',
      'map.missing': 'Offline map not installed or unreadable',
      'map.status_disconnected': 'Game Disconnected',
      'map.status_mismatch': 'Map does not match active game',
      'map.status_waiting': 'Waiting for truck position',
      'map.zoom_in': 'Zoom in',
      'map.zoom_out': 'Zoom out',
      'map.cam_nav': '3D Navigation View (Heading-Up)',
      'map.cam_north': '2D Overview (North-Up)',
      'map.follow': 'Recenter & Follow Truck',
      'map.dest_default': 'Destination',
      'music.now_playing': 'Now Playing',
      'music.idle': 'Nothing Playing',
      'music.unavailable': 'Windows Media Unavailable',
      'music.starting': 'Connecting',
      'music.offline': 'Service Disconnected',
      'music.play': 'Play',
      'music.pause': 'Pause',
      'music.prev': 'Previous',
      'music.next': 'Next',
      'music.shuffle': 'Shuffle',
      'music.repeat_off': 'Repeat Off',
      'music.repeat_list': 'Repeat All',
      'music.repeat_track': 'Repeat One',
      'music.app_volume': 'App Volume',
      'music.vol_browser_unsupported': 'Per-app volume not supported for browsers',
      'music.vol_no_session': 'No audio session found for active player',
      'music.open_full': 'Open Full-Screen Music',
      'music.settings': 'Music Settings',
      'settings.title': 'Settings',
      'settings.language': 'Language',
      'settings.language_desc': 'Switch display language for dashboard, navigation, and settings',
      'settings.units': 'Units',
      'settings.units_desc': 'Auto uses metric for ETS2 (km/h · L) and imperial for ATS (mph · gal)',
      'settings.units_auto': 'Auto (Follow Game)',
      'settings.units_metric': 'Metric (km/h · km · L)',
      'settings.units_imperial': 'Imperial (mph · mi · gal)',
      'settings.fullscreen': 'Display',
      'settings.fullscreen_enter': 'Enter Fullscreen',
      'settings.fullscreen_exit': 'Exit Fullscreen',
      'settings.on_top': 'Always on Top',
      'settings.on_top_desc': 'Keep SimPlay above other windows for compact single-monitor HUD use',
      'settings.relay_title': 'External Device Pure Relay Mode (Low Overhead)',
      'settings.relay_desc': 'Destroys local WebGL map & fluid rendering and only pushes data to phones, tablets, or external displays to save PC CPU/GPU',
      'settings.relay_enter': 'Enter Relay Mode',
      'settings.relay_autostart': 'Start Directly in Relay Mode',
      'settings.relay_autostart_desc': 'Ideal when using a phone/tablet permanently—skips loading local WebGL on startup',
      'relay.badge': 'Pure Relay Mode · Local Rendering Off',
      'relay.title': 'SimPlay External Relay Server',
      'relay.subtitle': 'Local MapLibre & fluid WebGL contexts have been released. Polling sleeps automatically when no external devices are connected.',
      'relay.exit': 'Restore Full UI',
      'relay.devices_label': 'Connected External Devices',
      'relay.devices_none': '0 connected (waiting for phone or tablet)',
      'relay.devices_count': '{count} connected',
      'relay.game_label': 'Game Telemetry Source',
      'relay.address_label': 'LAN Relay Address',
      'relay.cli_tip': 'Pro tip: launch with SimPlay.exe --headless to run with zero browser/WebView process.',
      'toast.relay_on': 'Switched to Pure Relay Mode — local rendering stopped',
      'toast.relay_off': 'Full desktop UI restored',
      'settings.setup_title': 'Environment & Open-Source Plugins',
      'settings.setup_summary': 'Checks game plugins and offline maps automatically on startup',
      'settings.setup_btn': 'Check & Install',
      'settings.sim_title': 'Built-in Driving Demo (No Game Needed)',
      'settings.sim_desc_off': 'Simulate driving on real Berlin roads with GPS route, traffic lights, and floating nav',
      'settings.sim_desc_on': 'Driving demo active · switch to Dashboard, Map, or Music to preview live',
      'settings.sim_full': 'City Route + Lights',
      'settings.sim_signal': 'Intersection Countdown',
      'settings.sim_highway': 'Autobahn Cruise',
      'settings.sim_night': 'Night Autobahn (Auto Dark + Speeding)',
      'settings.sim_free': 'Free Roam (No Route)',
      'settings.map_game': 'Game Map',
      'settings.map_game_auto': 'Auto Detect',
      'settings.map_theme': 'Map Theme',
      'settings.map_theme_desc': 'Auto switches between Daylight and Night based on headlights and in-game time',
      'settings.theme_auto': 'Auto Day & Night (Lights / Time)',
      'settings.theme_simplay': 'SimPlay Dark',
      'settings.theme_midnight': 'Midnight Nav',
      'settings.theme_daylight': 'Daylight',
      'settings.speed_alert': 'Speeding Alert',
      'settings.speed_alert_desc': 'Pulse the speed limit sign when exceeding the limit by 5 km/h (3 mph)',
      'settings.signal_title': 'Traffic Light & Gate Countdown',
      'settings.signal_source_link': 'View open-source plugin (ETS2LA · MIT)',
      'settings.fluid_title': 'Cover Fluid Background',
      'settings.fluid_best': 'Best',
      'settings.fluid_eco': 'Eco',
      'settings.fluid_static': 'Static',
      'settings.vol_restore': 'Restore Player Volume on Exit',
      'settings.vol_restore_desc': 'Restore original app volume on exit. Otherwise you will be prompted.',
      'settings.lan_title': 'LAN Second Screen',
      'settings.lan_setup_link': 'Certificate & Mobile Setup',
      'settings.lan_copy': 'Copy URL',
      'settings.lan_qr': 'QR Code',
      'settings.lan_qr_setup': 'First-time Setup (Cert)',
      'settings.lan_qr_direct': 'Direct HTTPS Launch',
      'settings.lan_qr_hint_setup': 'Scan with your phone camera to install & trust the local certificate',
      'settings.lan_qr_hint_direct': 'Once trusted, scan to open the encrypted dashboard directly',
      'settings.fw_checking': 'Checking Windows Firewall rules…',
      'settings.fw_allowed': 'Windows Firewall allows ports {http} / {https}',
      'settings.fw_blocked': 'No SimPlay firewall rule found (click to allow LAN phones to connect)',
      'settings.fw_allow_btn': 'Allow Firewall Ports',
      'settings.fw_allowing': 'Requesting permission…',
      'settings.awake_title': 'Keep Screen Awake',
      'settings.awake_status': 'Requesting wake lock',
      'settings.pixel_shift_title': 'OLED Pixel Shift',
      'settings.pixel_shift_status': 'Waiting for wake lock',
      'toast.copied': 'URL copied',
      'toast.copy_failed': 'Could not copy URL',
      'toast.timeout': 'Media player timed out',
      'toast.cmd_failed': 'Media player ignored command',
      'toast.sim_on': 'Driving demo enabled',
      'toast.sim_off': 'Driving demo disabled',
      'toast.sim_switched': 'Demo scenario switched',
      'toast.sim_failed': 'Failed to toggle driving demo',
      'toast.ontop_on': 'Always on top enabled',
      'toast.ontop_off': 'Always on top disabled',
      'toast.ontop_failed': 'Could not change always-on-top state',
      'toast.fw_ok': 'Windows Firewall rules added',
      'toast.fw_cancelled': 'Firewall permission cancelled',
      'toast.fw_failed': 'Failed to add firewall rules',
      'weekday': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      'unit.m': 'm',
      'unit.km': 'km',
      'unit.ft': 'ft',
      'unit.mi': 'mi',
      'unit.m_short': 'm',
      'unit.ft_short': 'ft',
    },
  };

  let currentLang = 'zh';
  let currentUnits = 'auto';

  try {
    const savedLang = localStorage.getItem(LANG_KEY);
    if (savedLang === 'zh' || savedLang === 'en') currentLang = savedLang;
  } catch (_) {}
  try {
    const savedUnits = localStorage.getItem(UNITS_KEY);
    if (savedUnits === 'auto' || savedUnits === 'metric' || savedUnits === 'imperial') currentUnits = savedUnits;
  } catch (_) {}

  function t(key, vars) {
    const table = dict[currentLang] || dict.zh;
    let value = table[key] ?? dict.zh[key] ?? key;
    if (typeof value === 'string' && vars) {
      for (const [k, v] of Object.entries(vars)) {
        value = value.replaceAll('{' + k + '}', String(v));
      }
    }
    return value;
  }

  function applyDom(root = document) {
    document.documentElement.lang = currentLang === 'en' ? 'en' : 'zh-CN';
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const key = el.dataset.i18n;
      const text = t(key);
      if (typeof text === 'string' && el.textContent !== text) el.textContent = text;
    }
    for (const el of root.querySelectorAll('[data-i18n-title]')) {
      const text = t(el.dataset.i18nTitle);
      if (typeof text === 'string') {
        el.title = text;
        if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
      }
    }
  }

  function setLang(lang) {
    if (lang !== 'zh' && lang !== 'en') return;
    if (lang === currentLang) return;
    currentLang = lang;
    try { localStorage.setItem(LANG_KEY, lang); } catch (_) {}
    applyDom();
    window.dispatchEvent(new CustomEvent('simplay:lang-change', { detail: lang }));
  }

  function setUnits(units) {
    if (!['auto', 'metric', 'imperial'].includes(units)) return;
    if (units === currentUnits) return;
    currentUnits = units;
    try { localStorage.setItem(UNITS_KEY, units); } catch (_) {}
    window.dispatchEvent(new CustomEvent('simplay:units-change', { detail: units }));
  }

  function resolveUnits(game) {
    if (currentUnits === 'metric' || currentUnits === 'imperial') return currentUnits;
    return game === 'ats' ? 'imperial' : 'metric';
  }

  const KM_TO_MI = 0.621371192;
  const L_TO_GAL = 0.264172052;
  const M_TO_FT = 3.2808399;

  function speedValue(kmh, units) {
    if (!Number.isFinite(kmh)) return null;
    return units === 'imperial' ? kmh * KM_TO_MI : kmh;
  }

  function speedUnit(units) {
    return units === 'imperial' ? 'mph' : 'km/h';
  }

  function distanceText(km, units) {
    if (!Number.isFinite(km) || km <= 0) return '';
    const val = units === 'imperial' ? km * KM_TO_MI : km;
    const unit = units === 'imperial' ? 'mi' : 'km';
    const num = val >= 100 ? String(Math.round(val)) : val.toFixed(1).replace(/\.0$/, '');
    return `${num} ${unit}`;
  }

  function shortDistSplit(meters, units) {
    if (!Number.isFinite(meters) || meters < 0) return ['—', ''];
    if (units === 'imperial') {
      const feet = meters * M_TO_FT;
      if (feet < 1000) return [String(Math.max(0, Math.round(feet / 10) * 10 || Math.round(feet))), t('unit.ft')];
      const mi = (meters / 1000) * KM_TO_MI;
      return [mi >= 100 ? String(Math.round(mi)) : mi.toFixed(1).replace(/\.0$/, ''), t('unit.mi')];
    }
    if (meters < 1000) return [String(Math.max(0, Math.round(meters))), t('unit.m')];
    const km = meters / 1000;
    return [km >= 100 ? String(Math.round(km)) : km.toFixed(1).replace(/\.0$/, ''), t('unit.km')];
  }

  function shortDistCompact(meters, units) {
    if (!Number.isFinite(meters) || meters < 0) return '';
    if (units === 'imperial') {
      return Math.round(meters * M_TO_FT) + ' ' + t('unit.ft_short');
    }
    return Math.round(meters) + ' ' + t('unit.m_short');
  }

  function fuelText(liters, capLiters, units) {
    if (!Number.isFinite(liters) || !Number.isFinite(capLiters) || capLiters <= 0) return '—';
    if (units === 'imperial') {
      return `${Math.round(liters * L_TO_GAL)}/${Math.round(capLiters * L_TO_GAL)} gal`;
    }
    return `${Math.round(liters)}/${Math.round(capLiters)} L`;
  }

  function formatGameEta(gameTimeMin, navSeconds) {
    if (!Number.isFinite(gameTimeMin) || gameTimeMin <= 0 || !Number.isFinite(navSeconds) || navSeconds <= 0) {
      return '';
    }
    const arrivalMin = Math.round(gameTimeMin + navSeconds / 60);
    const dayIdx = Math.floor(arrivalMin / 1440) % 7;
    const hh = Math.floor((arrivalMin % 1440) / 60);
    const mm = arrivalMin % 60;
    const days = t('weekday');
    const dayStr = Array.isArray(days) ? days[dayIdx] : '';
    const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    return `${t('card.eta_prefix')}${dayStr} ${clock}${t('card.eta_suffix')}`;
  }

  window.simplayI18n = {
    getLang: () => currentLang,
    setLang,
    getUnits: () => currentUnits,
    setUnits,
    resolveUnits,
    t,
    applyDom,
    speedValue,
    speedUnit,
    distanceText,
    shortDistSplit,
    shortDistCompact,
    fuelText,
    formatGameEta,
  };
})();
