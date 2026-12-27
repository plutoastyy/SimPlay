(() => {
  const missing = '—';
  const games = {
    ets2: { name: '欧卡 2', restCycle: 660, currency: '€' },
    ats: { name: '美卡', restCycle: 840, currency: '$' },
  };
  const eventNames = {
    tollgate: '收费站扣费',
    fined: '违章罚款',
    delivered: '交货结算',
    cancelled: '取消订单违约金',
    ferry: '渡轮扣费',
    train: '铁路运输扣费',
  };
  const signalStateMeta = {
    red: { label: '前方红灯', tone: 'red', lamps: ['red'] },
    orange_to_red: { label: '即将变红', tone: 'amber', lamps: ['amber'], urgent: true },
    orange_to_green: { label: '即将变绿', tone: 'amber', lamps: ['red', 'amber'] },
    green: { label: '绿灯通行', tone: 'green', lamps: ['green'] },
    sleep: { label: '黄灯闪烁', tone: 'amber', lamps: ['amber'], blink: true },
    closed: { label: '道闸已关', tone: 'red' },
    closing: { label: '道闸关闭中', tone: 'amber', urgent: true },
    opening: { label: '道闸开启中', tone: 'amber' },
    open: { label: '道闸已开', tone: 'green' },
  };
  const integer = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
  const dialNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0, useGrouping: false });
  const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

  function duration(minutes) {
    if (!Number.isFinite(minutes)) return missing;
    const total = Math.ceil(Math.abs(minutes));
    const hours = Math.floor(total / 60);
    return (hours ? hours + 'h' : '') + (total % 60) + 'm';
  }

  function distanceText(km) {
    if (!Number.isFinite(km) || km <= 0) return '';
    return (km >= 100 ? integer.format(Math.round(km)) : decimal.format(km)) + ' km';
  }

  function routeSummary(seconds, km) {
    const parts = [];
    if (Number.isFinite(seconds) && seconds > 0) parts.push(duration(seconds / 60));
    const dist = distanceText(km);
    if (dist) parts.push(dist);
    return parts.join(' · ');
  }

  function fatigue(minutes, cycle) {
    if (!Number.isFinite(minutes) || !cycle) return null;
    return Math.max(0, Math.min(100, (cycle - minutes) / cycle * 100));
  }

  function money(amount, currency) {
    const value = BigInt(amount);
    const sign = value < 0n ? '−' : value > 0n ? '+' : '';
    return sign + currency + integer.format(value < 0n ? -value : value);
  }

  const maneuverPaths = {
    straight: [
      ['path', { d: 'M18 32V7', stroke: '#ffffff', 'stroke-width': '4.2' }],
      ['path', { d: 'M10.5 14.5 18 6.5l7.5 8', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    slight_right: [
      ['path', { d: 'M14 33V16', stroke: 'rgba(255,255,255,0.34)', 'stroke-width': '3.4' }],
      ['path', { d: 'M14 33V23c0-4.5 2-8.2 5.6-11.2L26 7', stroke: '#ffffff', 'stroke-width': '4.4' }],
      ['path', { d: 'M17.5 6.8 26.8 6.4 25.5 15.6', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    slight_left: [
      ['path', { d: 'M22 33V16', stroke: 'rgba(255,255,255,0.34)', 'stroke-width': '3.4' }],
      ['path', { d: 'M22 33V23c0-4.5-2-8.2-5.6-11.2L10 7', stroke: '#ffffff', 'stroke-width': '4.4' }],
      ['path', { d: 'M18.5 6.8 9.2 6.4 10.5 15.6', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    right: [
      ['path', { d: 'M12 33V17a5 5 0 0 1 5-5h11', stroke: '#ffffff', 'stroke-width': '4.4' }],
      ['path', { d: 'M21.5 5.5 28.5 12l-7 6.5', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    left: [
      ['path', { d: 'M24 33V17a5 5 0 0 0-5-5H8', stroke: '#ffffff', 'stroke-width': '4.4' }],
      ['path', { d: 'M14.5 5.5 7.5 12l7 6.5', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    uturn_right: [
      ['path', { d: 'M11 33V15a7 7 0 0 1 14 0v13', stroke: '#ffffff', 'stroke-width': '4.2' }],
      ['path', { d: 'M19 22.5 25 29l6-6.5', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    uturn_left: [
      ['path', { d: 'M25 33V15a7 7 0 0 0-14 0v13', stroke: '#ffffff', 'stroke-width': '4.2' }],
      ['path', { d: 'M5 22.5 11 29l6-6.5', stroke: '#ffffff', 'stroke-width': '4.2' }],
    ],
    arrive: [
      ['path', { d: 'M18 33c0 0 10-8.5 10-16.5a10 10 0 1 0-20 0C8 24.5 18 33 18 33Z', stroke: '#ff645c', fill: '#ff4b45', 'stroke-width': '2.4' }],
      ['circle', { cx: '18', cy: '16.5', r: '3.6', fill: '#ffffff', stroke: 'none' }],
    ],
  };

  function renderManeuverIcon(container, kind) {
    if (!container || container.dataset.maneuver === kind) return;
    const shapes = maneuverPaths[kind] || maneuverPaths.straight;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({
      viewBox: '0 0 36 38', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(k, v);
    for (const [tag, attrs] of shapes) {
      const node = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
    }
    container.replaceChildren(svg);
    container.dataset.maneuver = kind;
  }

  function formatMetersSplit(meters) {
    if (!Number.isFinite(meters) || meters < 0) return ['—', ''];
    if (meters < 1000) return [String(Math.max(0, Math.round(meters))), '米'];
    const km = meters / 1000;
    return [km >= 100 ? String(Math.round(km)) : decimal.format(km), '公里'];
  }

  window.createTelemetryDisplay = (frame) => {
    const query = (selector) => document.querySelector(selector);
    const empty = query('#telemetryEmpty');
    const emptyTitle = empty.querySelector('strong');
    const emptyGame = empty.querySelector('span');
    const vehicleCard = query('#vehicleCard');
    const jobCard = query('#jobCard');
    const truckGame = query('#truckGame');
    const truckSpeed = query('#truckSpeed');
    const speedLimit = query('#speedLimit');
    const cruiseSign = query('#cruiseSign');
    const cruiseSpeed = query('#cruiseSpeed');
    const cargoType = query('#cargoType');
    const routeTime = query('#routeTime');
    const mapHud = query('#mapHud');
    const mapHudSpeed = query('#mapHudSpeed');
    const mapHudLimit = query('#mapHudLimit');
    const mapHudNav = query('#mapHudNav');
    const signalCard = query('#signalCard');
    const signalLamps = query('#signalLamps');
    const signalLampNodes = signalLamps ? [...signalLamps.querySelectorAll('[data-lamp]')] : [];
    const signalGateIcon = query('#signalGateIcon');
    const signalSeconds = query('#signalSeconds');
    const signalUnit = query('#signalUnit');
    const signalLabel = query('#signalLabel');
    const signalDistance = query('#signalDistance');
    const signalHudToggle = query('#signalHudToggle');
    const signalHudStatus = query('#signalHudStatus');
    const signalPluginLink = query('#signalPluginLink');
    const miniNavCard = query('#miniNavCard');
    const miniNavClose = query('#miniNavClose');
    const miniNavBody = query('#miniNavBody');
    const miniNavRestore = query('#miniNavRestore');
    const miniNavArrow = query('#miniNavArrow');
    const miniNavDist = query('#miniNavDist');
    const miniNavUnit = query('#miniNavUnit');
    const miniNavSub = query('#miniNavSub');
    const miniNavRing = query('#miniNavRing');
    const miniNavLamps = query('#miniNavLamps');
    const miniNavLampNodes = miniNavLamps ? [...miniNavLamps.querySelectorAll('.mini-nav-lamp')] : [];
    const miniNavRingVal = query('#miniNavRingVal');
    const miniNavRingSub = query('#miniNavRingSub');
    const banner = query('#telemetryBanner');
    const eventTitle = query('#telemetryEventTitle');
    const eventAmount = query('#telemetryEventAmount');
    const meters = Object.fromEntries([...frame.querySelectorAll('[data-meter]')].map((row) => [
      row.dataset.meter, { row, value: row.querySelector('.telemetry-meter-value'), gauge: row.querySelector('progress') },
    ]));
    const seenEvents = new Set();
    const pendingEvents = [];
    let bannerTimer = null;
    let signature = '';
    let signalEnabled = true;
    let lastSignalData = null;
    let miniNavDismissed = false;
    let lastMiniNavPayload = null;
    try { signalEnabled = localStorage.getItem('simplay_signal_hud') !== 'off'; } catch (_) {}

    function renderMiniNav(data) {
      lastMiniNavPayload = data;
      if (!miniNavCard) return;
      const live = data && (data.status === 'connected' || data.status === 'paused');
      const turn = live ? data.nav_turn : null;
      const signal = live && signalEnabled ? data.signal_ahead : null;
      const signalMeta = signal ? signalStateMeta[signal.state] : null;
      const hasContent = Boolean(live && (turn || signalMeta));
      const inPureView = frame.dataset.view === 'music' || frame.dataset.view === 'settings';
      const showCard = hasContent && !miniNavDismissed;

      miniNavCard.classList.toggle('is-visible', showCard);
      miniNavCard.setAttribute('aria-hidden', String(!(showCard && inPureView)));
      frame.classList.toggle('has-mini-nav', showCard);
      if (miniNavRestore) miniNavRestore.hidden = !(hasContent && miniNavDismissed);
      if (!showCard) return;

      // Left section: turn maneuver + distance (or live speed during free-roam signal alert)
      if (turn) {
        renderManeuverIcon(miniNavArrow, turn.maneuver || 'straight');
        const [num, unit] = formatMetersSplit(turn.dist_m);
        setText(miniNavDist, num);
        setText(miniNavUnit, unit);
        const navSeconds = Number.isFinite(data.job?.remaining_seconds) ? data.job.remaining_seconds : data.nav_seconds;
        const navKm = Number.isFinite(data.job?.remaining_km) ? data.job.remaining_km : data.nav_km;
        const summary = routeSummary(navSeconds, navKm);
        const subText = turn.maneuver === 'arrive'
          ? (turn.dest_label || '即将到达')
          : (summary || turn.dest_label || '');
        setText(miniNavSub, subText);
      } else {
        renderManeuverIcon(miniNavArrow, 'straight');
        setText(miniNavDist, Number.isFinite(data.speed_kmh) ? dialNumber.format(data.speed_kmh) : missing);
        setText(miniNavUnit, 'km/h');
        setText(miniNavSub, signalMeta?.label || '');
      }

      // Right circular badge: live traffic light / gate countdown OR speed limit / speed
      let pct = 16;
      if (signalMeta) {
        const isGate = signal.kind === 'gate';
        const rem = Number.isFinite(signal.remaining_s) && signal.remaining_s > 0 ? Math.ceil(signal.remaining_s) : null;
        miniNavRing.dataset.mode = 'signal';
        miniNavRing.dataset.tone = signalMeta.tone;
        miniNavRing.dataset.blink = String(Boolean(signalMeta.blink));
        if (miniNavLamps) miniNavLamps.hidden = isGate;
        if (!isGate) {
          for (const lamp of miniNavLampNodes) {
            lamp.classList.toggle('is-on', signalMeta.lamps.includes(lamp.dataset.lamp));
          }
        }
        if (rem !== null) {
          miniNavRingVal.hidden = false;
          setText(miniNavRingVal, rem + 's');
        } else if (isGate) {
          miniNavRingVal.hidden = false;
          setText(miniNavRingVal, '道闸');
        } else {
          miniNavRingVal.hidden = true;
        }
        const sigDist = Number.isFinite(signal.dist_m) ? Math.max(0, Math.round(signal.dist_m)) : null;
        setText(miniNavRingSub, sigDist !== null ? sigDist + '米' : signalMeta.label);
        if (sigDist !== null) {
          pct = Math.max(6, Math.min(98, (1 - Math.min(sigDist, 135) / 135) * 100));
        }
      } else {
        delete miniNavRing.dataset.tone;
        delete miniNavRing.dataset.blink;
        if (miniNavLamps) miniNavLamps.hidden = true;
        miniNavRingVal.hidden = false;
        const hasLimit = Number.isFinite(data.limit_kmh) && data.limit_kmh > 0;
        if (hasLimit) {
          miniNavRing.dataset.mode = 'limit';
          setText(miniNavRingVal, dialNumber.format(data.limit_kmh));
          setText(miniNavRingSub, Number.isFinite(data.speed_kmh) ? dialNumber.format(data.speed_kmh) + ' km/h' : '限速');
        } else {
          miniNavRing.dataset.mode = 'speed';
          setText(miniNavRingVal, Number.isFinite(data.speed_kmh) ? dialNumber.format(data.speed_kmh) : missing);
          setText(miniNavRingSub, 'km/h');
        }
        if (turn && turn.maneuver !== 'straight' && Number.isFinite(turn.dist_m)) {
          pct = Math.max(8, Math.min(98, (1 - Math.min(turn.dist_m, 500) / 500) * 100));
        }
      }
      miniNavCard.style.setProperty('--mnav-pct', pct.toFixed(1) + '%');
    }

    miniNavClose?.addEventListener('click', (event) => {
      event.stopPropagation();
      miniNavDismissed = true;
      renderMiniNav(lastMiniNavPayload);
    });
    miniNavRestore?.addEventListener('click', () => {
      miniNavDismissed = false;
      renderMiniNav(lastMiniNavPayload);
    });
    miniNavBody?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('simplay:open-map'));
    });
    miniNavBody?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('simplay:open-map'));
      }
    });
    window.addEventListener('simplay:view-change', (event) => {
      const nextView = event.detail;
      if (nextView === 'home' || nextView === 'map') {
        miniNavDismissed = false;
      }
      renderMiniNav(lastMiniNavPayload);
    });

    function renderSignal(signal, source, live) {
      if (signalHudToggle) signalHudToggle.setAttribute('aria-checked', String(signalEnabled));
      if (signalHudStatus) {
        const active = live && source === 'ets2la';
        setText(signalHudStatus, !signalEnabled ? '已关闭红绿灯与道闸倒计时提示'
          : active ? '已接入 ETS2LA 开源信号源 · 实时感知中'
          : '等待扩展插件（可在上方「运行环境与开源插件安装」一键安装 ets2la_plugin.dll，支持 1.59–1.62）');
        if (signalPluginLink) signalPluginLink.hidden = active;
      }
      if (!signalCard) return;
      const meta = live && signalEnabled && signal ? signalStateMeta[signal.state] : null;
      const visible = Boolean(meta);
      signalCard.classList.toggle('is-visible', visible);
      signalCard.setAttribute('aria-hidden', String(!visible));
      if (!visible) return;

      const isGate = signal.kind === 'gate';
      signalCard.dataset.tone = meta.tone;
      signalCard.dataset.blink = String(Boolean(meta.blink));
      const rem = Number.isFinite(signal.remaining_s) && signal.remaining_s > 0 ? Math.ceil(signal.remaining_s) : null;
      const urgent = Boolean(meta.urgent || (rem !== null && rem <= 3 && (signal.state === 'green' || signal.state === 'red')));
      signalCard.dataset.urgent = String(urgent);
      if (isGate) signalCard.dataset.gate = signal.state;
      else delete signalCard.dataset.gate;

      if (signalLamps) signalLamps.hidden = isGate;
      if (signalGateIcon) signalGateIcon.hidden = !isGate;
      if (!isGate) {
        for (const lamp of signalLampNodes) {
          lamp.classList.toggle('is-on', meta.lamps.includes(lamp.dataset.lamp));
        }
      }
      setText(signalSeconds, rem !== null ? dialNumber.format(rem) : '—');
      if (signalUnit) signalUnit.hidden = rem === null;
      setText(signalLabel, meta.label);
      const distText = Number.isFinite(signal.dist_m) ? (signal.dist_m <= 15 ? '路口前方' : '前方 ' + integer.format(signal.dist_m) + ' m') : '';
      setText(signalDistance, distText);
    }

    signalHudToggle?.addEventListener('click', () => {
      signalEnabled = !signalEnabled;
      try { localStorage.setItem('simplay_signal_hud', signalEnabled ? 'on' : 'off'); } catch (_) {}
      window.dispatchEvent(new CustomEvent('simplay:signal-toggle', { detail: signalEnabled }));
      renderSignal(lastSignalData?.signal_ahead, lastSignalData?.signal_source, Boolean(lastSignalData?.live));
      renderMiniNav(lastMiniNavPayload);
    });
    renderSignal(null, null, false);

    function setText(node, value) {
      if (node.textContent !== value) node.textContent = value;
    }

    function setDial(node, value) {
      const text = Number.isFinite(value) ? dialNumber.format(value) : missing;
      setText(node, text);
      node.dataset.digits = Math.min(4, text.length);
    }

    function setMeter(key, level, alert, text) {
      const { row, value, gauge } = meters[key];
      const available = Number.isFinite(level);
      setText(value, text ?? (available ? decimal.format(level) + '%' : missing));
      row.classList.toggle('telemetry-warning', available && alert);
      row.classList.toggle('telemetry-unavailable', !available);
      gauge.value = available ? Math.max(0, Math.min(100, level)) : 0;
      gauge.setAttribute('aria-hidden', String(!available));
    }

    function showNextEvent() {
      const event = pendingEvents.shift();
      bannerTimer = null;
      banner.classList.toggle('is-visible', Boolean(event));
      banner.setAttribute('aria-hidden', String(!event));
      if (!event) return;
      setText(eventTitle, eventNames[event.kind]);
      setText(eventAmount, money(event.amount, event.currency));
      banner.dataset.direction = event.amount.startsWith('-') ? 'debit' : event.amount === '0' ? 'none' : 'credit';
      bannerTimer = setTimeout(showNextEvent, 4300);
    }

    function receiveEvents(events, currency) {
      for (const event of events) {
        if (!eventNames[event.kind] || seenEvents.has(event.id)) continue;
        seenEvents.add(event.id);
        if (seenEvents.size > 16) seenEvents.delete(seenEvents.values().next().value);
        pendingEvents.push({ ...event, currency });
      }
      if (bannerTimer === null) showNextEvent();
    }

    return (data = { status: 'disconnected' }) => {
      const { position: _ignoredPosition, semaphores: _ignoredSemaphores, ...displayData } = data;
      const nextSignature = JSON.stringify(displayData);
      if (nextSignature === signature) return;
      signature = nextSignature;
      const game = games[data.game];
      const gameName = game?.name || '欧卡 2 / 美卡';
      const live = data.status === 'connected' || data.status === 'paused';
      lastSignalData = { signal_ahead: data.signal_ahead || null, signal_source: data.signal_source || null, live };
      renderSignal(lastSignalData.signal_ahead, lastSignalData.signal_source, live);
      renderMiniNav(data);
      frame.dataset.telemetry = live ? 'live' : 'idle';
      empty.hidden = live;
      vehicleCard.hidden = jobCard.hidden = !live;
      if (!live) {
        if (mapHud) mapHud.hidden = true;
        setText(emptyTitle, ({
          waiting: '等待驾驶数据',
          unsupported: '遥测插件版本不兼容',
          offline: 'SimPlay 已断开',
        })[data.status] || '游戏未连接');
        setText(emptyGame, gameName);
        clearTimeout(bannerTimer);
        bannerTimer = null;
        pendingEvents.length = 0;
        banner.classList.remove('is-visible');
        banner.setAttribute('aria-hidden', 'true');
        return;
      }

      setText(truckGame, gameName + (data.simulated ? ' · 模拟测试' : '') + (data.status === 'paused' ? ' · 已暂停' : ''));
      setDial(truckSpeed, data.speed_kmh);
      setDial(speedLimit, data.limit_kmh);
      speedLimit.classList.toggle('no-limit', !Number.isFinite(data.limit_kmh));
      cruiseSign.hidden = !(data.cruise_active && Number.isFinite(data.cruise_kmh));
      setDial(cruiseSpeed, data.cruise_kmh);

      const fuel = data.fuel_capacity_l > 0 && Number.isFinite(data.fuel_l)
        ? data.fuel_l / data.fuel_capacity_l * 100 : null;
      setMeter('fuel', fuel, fuel <= 10, Number.isFinite(fuel)
        ? integer.format(data.fuel_l) + '/' + integer.format(data.fuel_capacity_l) + ' L' : missing);
      setMeter('truck', data.wear_pct, data.wear_pct >= 60);

      const job = data.job;
      setText(cargoType, job ? job.cargo || missing : '当前无运单');
      cargoType.title = job?.cargo || '';
      const navSeconds = Number.isFinite(job?.remaining_seconds) ? job.remaining_seconds : data.nav_seconds;
      const navKm = Number.isFinite(job?.remaining_km) ? job.remaining_km : data.nav_km;
      const summary = routeSummary(navSeconds, navKm);
      setText(routeTime, summary || missing);
      if (mapHud) {
        mapHud.hidden = false;
        setText(mapHudSpeed, Number.isFinite(data.speed_kmh) ? dialNumber.format(data.speed_kmh) : missing);
        const hasLimit = Number.isFinite(data.limit_kmh) && data.limit_kmh > 0;
        mapHudLimit.hidden = !hasLimit;
        if (hasLimit) setText(mapHudLimit, dialNumber.format(data.limit_kmh));
        mapHudNav.hidden = !summary;
        if (summary) setText(mapHudNav, summary);
      }
      setMeter('trailer', data.trailer_wear_pct, data.trailer_wear_pct >= 60);
      setMeter('cargo', job?.damage_pct, job?.damage_pct >= 80);

      const restMinutes = data.rest_minutes;
      // A zero in shared memory can also mean the plugin received no rest data.
      const restAvailable = data.fatigue_enabled !== false && Number.isFinite(restMinutes)
        && (restMinutes !== 0 || data.fatigue_enabled === true);
      meters.rest.row.classList.toggle('telemetry-rest-off', !restAvailable);
      const fatigueLevel = restAvailable ? fatigue(restMinutes, game?.restCycle) : null;
      setMeter('rest', fatigueLevel, fatigueLevel >= 80, restAvailable
        ? (restMinutes < 0 ? '已超时 ' : '距休息 ') + duration(restMinutes) : missing);
      receiveEvents(data.events || [], game?.currency || '');
    };
  };
})();
