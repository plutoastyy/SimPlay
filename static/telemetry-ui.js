(() => {
  const missing = '—';
  const i18n = () => window.simplayI18n;
  const tr = (key, vars) => i18n()?.t(key, vars) ?? key;
  const games = {
    ets2: { key: 'game.ets2', restCycle: 660, currency: '€' },
    ats: { key: 'game.ats', restCycle: 840, currency: '$' },
  };
  const eventKeys = {
    tollgate: 'event.tollgate',
    fined: 'event.fined',
    delivered: 'event.delivered',
    cancelled: 'event.cancelled',
    ferry: 'event.ferry',
    train: 'event.train',
  };
  const signalStateMeta = {
    red: { key: 'signal.red', tone: 'red', lamps: ['red'] },
    orange_to_red: { key: 'signal.orange_to_red', tone: 'amber', lamps: ['amber'], urgent: true },
    orange_to_green: { key: 'signal.orange_to_green', tone: 'amber', lamps: ['red', 'amber'] },
    green: { key: 'signal.green', tone: 'green', lamps: ['green'] },
    sleep: { key: 'signal.sleep', tone: 'amber', lamps: ['amber'], blink: true },
    closed: { key: 'signal.closed', tone: 'red' },
    closing: { key: 'signal.closing', tone: 'amber', urgent: true },
    opening: { key: 'signal.opening', tone: 'amber' },
    open: { key: 'signal.open', tone: 'green' },
  };
  const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const dialNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: false });
  const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

  function duration(minutes) {
    if (!Number.isFinite(minutes)) return missing;
    const total = Math.ceil(Math.abs(minutes));
    const hours = Math.floor(total / 60);
    return (hours ? hours + 'h' : '') + (total % 60) + 'm';
  }

  function routeSummary(seconds, km, units) {
    const parts = [];
    if (Number.isFinite(seconds) && seconds > 0) parts.push(duration(seconds / 60));
    const dist = i18n() ? i18n().distanceText(km, units) : (Number.isFinite(km) && km > 0 ? decimal.format(km) + ' km' : '');
    if (dist) parts.push(dist);
    return parts.join(' · ');
  }

  function formatGear(gear) {
    if (!Number.isFinite(gear)) return '';
    if (gear === 0) return 'N';
    if (gear < 0) return 'R' + Math.abs(Math.trunc(gear));
    return String(Math.trunc(gear));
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

  function formatMetersSplit(meters, units) {
    if (i18n()) return i18n().shortDistSplit(meters, units);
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
    const truckSpeedUnit = query('#truckSpeedUnit');
    const truckGear = query('#truckGear');
    const indLeft = query('#indLeft');
    const indRight = query('#indRight');
    const indBeam = query('#indBeam');
    const indRetarder = query('#indRetarder');
    const indPark = query('#indPark');
    const indAir = query('#indAir');
    const speedLimit = query('#speedLimit');
    const cruiseSign = query('#cruiseSign');
    const cruiseSpeed = query('#cruiseSpeed');
    const cargoType = query('#cargoType');
    const routeTime = query('#routeTime');
    const routeClock = query('#routeClock');
    const mapHud = query('#mapHud');
    const mapHudSpeed = query('#mapHudSpeed');
    const mapHudUnit = query('#mapHudUnit');
    const mapHudGear = query('#mapHudGear');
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
    let speedAlertEnabled = true;
    let lastSignalData = null;
    let miniNavDismissed = false;
    let lastMiniNavPayload = null;
    let lastRawData = { status: 'disconnected' };
    try { signalEnabled = localStorage.getItem('simplay_signal_hud') !== 'off'; } catch (_) {}
    try { speedAlertEnabled = localStorage.getItem('simplay_speed_alert') !== 'off'; } catch (_) {}

    function isSpeeding(data) {
      if (!speedAlertEnabled || !data) return false;
      const speed = data.speed_kmh;
      const limit = data.limit_kmh;
      return Number.isFinite(speed) && Number.isFinite(limit) && limit > 0 && speed > limit + 5;
    }

    function renderIndicators(ind) {
      const has = Boolean(ind && typeof ind === 'object');
      const leftOn = has && Boolean(ind.blinker_left || ind.hazard);
      const rightOn = has && Boolean(ind.blinker_right || ind.hazard);
      if (indLeft) {
        indLeft.classList.toggle('is-on', leftOn);
        indLeft.title = tr('ind.blinker_left');
      }
      if (indRight) {
        indRight.classList.toggle('is-on', rightOn);
        indRight.title = tr('ind.blinker_right');
      }
      if (indBeam) {
        const state = !has ? '' : ind.beam_high ? 'high' : (ind.beam_low || ind.parking_lights) ? 'low' : '';
        if (state) indBeam.dataset.state = state;
        else delete indBeam.dataset.state;
        indBeam.title = state === 'high' ? tr('ind.beam_high') : tr('ind.beam_low');
      }
      if (indRetarder) {
        const retLevel = has && Number(ind.retarder) > 0 ? Number(ind.retarder) : 0;
        const motor = has && Boolean(ind.motor_brake);
        const show = retLevel > 0 || motor;
        indRetarder.hidden = !show;
        if (show) {
          indRetarder.dataset.tone = 'amber';
          setText(indRetarder, retLevel > 0 ? (retLevel > 1 ? 'R' + retLevel : 'R') : 'EB');
          indRetarder.title = retLevel > 0 ? tr('ind.retarder') : tr('ind.motor_brake');
        }
      }
      if (indPark) {
        const on = has && Boolean(ind.park_brake);
        indPark.hidden = !on;
        if (on) {
          indPark.dataset.tone = 'red';
          indPark.title = tr('ind.park_brake');
        }
      }
      if (indAir) {
        const on = has && Boolean(ind.air_warning);
        indAir.hidden = !on;
        if (on) {
          indAir.dataset.tone = 'red';
          indAir.title = tr('ind.air_warning');
        }
      }
    }

    function renderMiniNav(data) {
      lastMiniNavPayload = data;
      if (!miniNavCard) return;
      const live = data && (data.status === 'connected' || data.status === 'paused');
      const units = i18n()?.resolveUnits(data?.game) || 'metric';
      const unitSpeed = i18n()?.speedUnit(units) || 'km/h';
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

      const dispSpeed = i18n() ? i18n().speedValue(data.speed_kmh, units) : data.speed_kmh;
      const dispLimit = i18n() ? i18n().speedValue(data.limit_kmh, units) : data.limit_kmh;

      // Left section: turn maneuver + distance (or live speed during free-roam signal alert)
      if (turn) {
        renderManeuverIcon(miniNavArrow, turn.maneuver || 'straight');
        const [num, unit] = formatMetersSplit(turn.dist_m, units);
        setText(miniNavDist, num);
        setText(miniNavUnit, unit);
        const navSeconds = Number.isFinite(data.job?.remaining_seconds) ? data.job.remaining_seconds : data.nav_seconds;
        const navKm = Number.isFinite(data.job?.remaining_km) ? data.job.remaining_km : data.nav_km;
        const summary = routeSummary(navSeconds, navKm, units);
        const subText = turn.maneuver === 'arrive'
          ? (turn.dest_label || tr('mini.arriving'))
          : (summary || turn.dest_label || '');
        setText(miniNavSub, subText);
      } else {
        renderManeuverIcon(miniNavArrow, 'straight');
        setText(miniNavDist, Number.isFinite(dispSpeed) ? dialNumber.format(dispSpeed) : missing);
        setText(miniNavUnit, unitSpeed);
        setText(miniNavSub, signalMeta ? tr(signalMeta.key) : '');
      }

      // Right circular badge: live traffic light / gate countdown OR speed limit / speed
      let pct = 16;
      const speeding = isSpeeding(data);
      if (signalMeta) {
        const isGate = signal.kind === 'gate';
        const rem = Number.isFinite(signal.remaining_s) && signal.remaining_s > 0 ? Math.ceil(signal.remaining_s) : null;
        miniNavRing.dataset.mode = 'signal';
        miniNavRing.dataset.tone = signalMeta.tone;
        miniNavRing.dataset.blink = String(Boolean(signalMeta.blink));
        miniNavRing.classList.remove('is-speeding');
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
          setText(miniNavRingVal, tr('signal.gate_short'));
        } else {
          miniNavRingVal.hidden = true;
        }
        const sigDist = Number.isFinite(signal.dist_m) ? Math.max(0, Math.round(signal.dist_m)) : null;
        const distLabel = sigDist !== null
          ? (i18n() ? i18n().shortDistCompact(sigDist, units) : sigDist + 'm')
          : tr(signalMeta.key);
        setText(miniNavRingSub, distLabel);
        if (sigDist !== null) {
          pct = Math.max(6, Math.min(98, (1 - Math.min(sigDist, 135) / 135) * 100));
        }
      } else {
        delete miniNavRing.dataset.tone;
        delete miniNavRing.dataset.blink;
        if (miniNavLamps) miniNavLamps.hidden = true;
        miniNavRingVal.hidden = false;
        const hasLimit = Number.isFinite(dispLimit) && dispLimit > 0;
        if (hasLimit) {
          miniNavRing.dataset.mode = 'limit';
          miniNavRing.classList.toggle('is-speeding', speeding);
          setText(miniNavRingVal, dialNumber.format(dispLimit));
          setText(miniNavRingSub, Number.isFinite(dispSpeed) ? dialNumber.format(dispSpeed) + ' ' + unitSpeed : tr('mini.limit'));
        } else {
          miniNavRing.dataset.mode = 'speed';
          miniNavRing.classList.remove('is-speeding');
          setText(miniNavRingVal, Number.isFinite(dispSpeed) ? dialNumber.format(dispSpeed) : missing);
          setText(miniNavRingSub, unitSpeed);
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

    function renderSignal(signal, source, live, game) {
      if (signalHudToggle) signalHudToggle.setAttribute('aria-checked', String(signalEnabled));
      if (signalHudStatus) {
        const active = live && source === 'ets2la';
        setText(signalHudStatus, !signalEnabled ? tr('signal.status_off')
          : active ? tr('signal.status_active')
          : tr('signal.status_waiting'));
        if (signalPluginLink) signalPluginLink.hidden = active;
      }
      if (!signalCard) return;
      const meta = live && signalEnabled && signal ? signalStateMeta[signal.state] : null;
      const visible = Boolean(meta);
      signalCard.classList.toggle('is-visible', visible);
      signalCard.setAttribute('aria-hidden', String(!visible));
      if (!visible) return;

      const units = i18n()?.resolveUnits(game) || 'metric';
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
      setText(signalLabel, tr(meta.key));
      const distText = Number.isFinite(signal.dist_m)
        ? (signal.dist_m <= 15
          ? tr('signal.at_intersection')
          : tr('signal.ahead_prefix') + (i18n() ? i18n().shortDistCompact(signal.dist_m, units) : integer.format(signal.dist_m) + ' m'))
        : '';
      setText(signalDistance, distText);
    }

    signalHudToggle?.addEventListener('click', () => {
      signalEnabled = !signalEnabled;
      try { localStorage.setItem('simplay_signal_hud', signalEnabled ? 'on' : 'off'); } catch (_) {}
      window.dispatchEvent(new CustomEvent('simplay:signal-toggle', { detail: signalEnabled }));
      renderSignal(lastSignalData?.signal_ahead, lastSignalData?.signal_source, Boolean(lastSignalData?.live), lastRawData?.game);
      renderMiniNav(lastMiniNavPayload);
    });
    renderSignal(null, null, false, null);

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
      setText(eventTitle, tr(eventKeys[event.kind]));
      setText(eventAmount, money(event.amount, event.currency));
      banner.dataset.direction = event.amount.startsWith('-') ? 'debit' : event.amount === '0' ? 'none' : 'credit';
      bannerTimer = setTimeout(showNextEvent, 4300);
    }

    function receiveEvents(events, currency) {
      for (const event of events) {
        if (!eventKeys[event.kind] || seenEvents.has(event.id)) continue;
        seenEvents.add(event.id);
        if (seenEvents.size > 16) seenEvents.delete(seenEvents.values().next().value);
        pendingEvents.push({ ...event, currency });
      }
      if (bannerTimer === null) showNextEvent();
    }

    function render(data = { status: 'disconnected' }, force = false) {
      lastRawData = data;
      const { position: _ignoredPosition, semaphores: _ignoredSemaphores, ...displayData } = data;
      const prefSig = `${i18n()?.getLang() || 'zh'}|${i18n()?.getUnits() || 'auto'}|${speedAlertEnabled ? 1 : 0}`;
      const nextSignature = prefSig + '|' + JSON.stringify(displayData);
      if (!force && nextSignature === signature) return;
      signature = nextSignature;
      const game = games[data.game];
      const gameName = game ? tr(game.key) : tr('game.both');
      const units = i18n()?.resolveUnits(data.game) || 'metric';
      const unitSpeed = i18n()?.speedUnit(units) || 'km/h';
      const live = data.status === 'connected' || data.status === 'paused';
      lastSignalData = { signal_ahead: data.signal_ahead || null, signal_source: data.signal_source || null, live };
      renderSignal(lastSignalData.signal_ahead, lastSignalData.signal_source, live, data.game);
      renderMiniNav(data);
      frame.dataset.telemetry = live ? 'live' : 'idle';
      empty.hidden = live;
      vehicleCard.hidden = jobCard.hidden = !live;
      if (!live) {
        if (mapHud) mapHud.hidden = true;
        vehicleCard.classList.remove('is-speeding');
        setText(emptyTitle, ({
          waiting: tr('card.empty_waiting'),
          unsupported: tr('card.empty_unsupported'),
          offline: tr('card.empty_offline'),
        })[data.status] || tr('card.empty_disconnected'));
        setText(emptyGame, gameName);
        clearTimeout(bannerTimer);
        bannerTimer = null;
        pendingEvents.length = 0;
        banner.classList.remove('is-visible');
        banner.setAttribute('aria-hidden', 'true');
        return;
      }

      const speedDisp = i18n() ? i18n().speedValue(data.speed_kmh, units) : data.speed_kmh;
      const limitDisp = i18n() ? i18n().speedValue(data.limit_kmh, units) : data.limit_kmh;
      const cruiseDisp = i18n() ? i18n().speedValue(data.cruise_kmh, units) : data.cruise_kmh;
      const speeding = isSpeeding(data);

      setText(truckGame, gameName
        + (data.simulated ? ' · ' + tr('card.simulated') : '')
        + (data.status === 'paused' ? ' · ' + tr('card.paused') : ''));
      setDial(truckSpeed, speedDisp);
      if (truckSpeedUnit) setText(truckSpeedUnit, unitSpeed);
      const gearText = formatGear(data.gear);
      if (truckGear) {
        truckGear.hidden = !gearText;
        if (gearText) {
          setText(truckGear, gearText);
          truckGear.dataset.gear = gearText.startsWith('R') ? 'R' : gearText === 'N' ? 'N' : 'D';
        }
      }
      renderIndicators(data.indicators);
      vehicleCard.classList.toggle('is-speeding', speeding);

      setDial(speedLimit, limitDisp);
      speedLimit.classList.toggle('no-limit', !Number.isFinite(limitDisp));
      cruiseSign.hidden = !(data.cruise_active && Number.isFinite(cruiseDisp));
      setDial(cruiseSpeed, cruiseDisp);

      const job = data.job;
      const navSeconds = Number.isFinite(job?.remaining_seconds) ? job.remaining_seconds : data.nav_seconds;
      const navKm = Number.isFinite(job?.remaining_km) ? job.remaining_km : data.nav_km;

      const fuel = data.fuel_capacity_l > 0 && Number.isFinite(data.fuel_l)
        ? data.fuel_l / data.fuel_capacity_l * 100 : null;
      const fuelShortForTrip = Number.isFinite(data.fuel_range_km) && Number.isFinite(navKm)
        && navKm > 0 && data.fuel_range_km < navKm;
      const fuelAlert = (fuel !== null && fuel <= 10) || Boolean(data.indicators?.fuel_warning) || fuelShortForTrip;
      setMeter('fuel', fuel, fuelAlert, Number.isFinite(fuel)
        ? (i18n() ? i18n().fuelText(data.fuel_l, data.fuel_capacity_l, units)
          : integer.format(data.fuel_l) + '/' + integer.format(data.fuel_capacity_l) + ' L')
        : missing);
      meters.fuel.row.title = fuelShortForTrip ? tr('card.fuel_low_route') : '';
      setMeter('truck', data.wear_pct, data.wear_pct >= 60);

      setText(cargoType, job ? job.cargo || missing : tr('card.no_job'));
      cargoType.title = job?.cargo || '';
      const summary = routeSummary(navSeconds, navKm, units);
      setText(routeTime, summary || missing);
      const etaClock = i18n()?.formatGameEta(data.game_time_minutes, navSeconds) || '';
      if (routeClock) {
        routeClock.hidden = !etaClock;
        if (etaClock) setText(routeClock, etaClock);
      }
      if (mapHud) {
        mapHud.hidden = false;
        mapHud.classList.toggle('is-speeding', speeding);
        setText(mapHudSpeed, Number.isFinite(speedDisp) ? dialNumber.format(speedDisp) : missing);
        if (mapHudUnit) setText(mapHudUnit, unitSpeed);
        if (mapHudGear) {
          mapHudGear.hidden = !gearText;
          if (gearText) {
            setText(mapHudGear, gearText);
            mapHudGear.dataset.gear = gearText.startsWith('R') ? 'R' : gearText === 'N' ? 'N' : 'D';
          }
        }
        const hasLimit = Number.isFinite(limitDisp) && limitDisp > 0;
        mapHudLimit.hidden = !hasLimit;
        if (hasLimit) setText(mapHudLimit, dialNumber.format(limitDisp));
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
        ? (restMinutes < 0 ? tr('card.rest_overdue') : tr('card.rest_prefix')) + duration(restMinutes) : missing);
      receiveEvents(data.events || [], game?.currency || '');
    }

    const rerender = () => render(lastRawData, true);
    window.addEventListener('simplay:lang-change', rerender);
    window.addEventListener('simplay:units-change', rerender);
    window.addEventListener('simplay:speed-alert-change', (event) => {
      speedAlertEnabled = Boolean(event.detail);
      rerender();
    });

    return render;
  };
})();
