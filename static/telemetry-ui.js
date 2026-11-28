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
  const integer = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
  const dialNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0, useGrouping: false });
  const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

  function duration(minutes) {
    if (!Number.isFinite(minutes)) return missing;
    const total = Math.ceil(Math.abs(minutes));
    const hours = Math.floor(total / 60);
    return (hours ? hours + 'h' : '') + (total % 60) + 'm';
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
      banner.hidden = !event;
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
      const nextSignature = JSON.stringify(data);
      if (nextSignature === signature) return;
      signature = nextSignature;
      const game = games[data.game];
      const gameName = game?.name || '欧卡 2 / 美卡';
      const live = data.status === 'connected' || data.status === 'paused';
      frame.dataset.telemetry = live ? 'live' : 'idle';
      empty.hidden = live;
      vehicleCard.hidden = jobCard.hidden = !live;
      if (!live) {
        setText(emptyTitle, ({
          waiting: '等待驾驶数据',
          unsupported: '遥测插件版本不兼容',
          offline: 'SimPlay 已断开',
        })[data.status] || '游戏未连接');
        setText(emptyGame, gameName);
        clearTimeout(bannerTimer);
        bannerTimer = null;
        pendingEvents.length = 0;
        banner.hidden = true;
        return;
      }

      setText(truckGame, gameName + (data.status === 'paused' ? ' · 已暂停' : ''));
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
      setText(routeTime, Number.isFinite(job?.remaining_seconds) ? duration(job.remaining_seconds / 60) : missing);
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
