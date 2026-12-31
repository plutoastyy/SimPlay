(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const preview = location.protocol === 'file:' || new URLSearchParams(location.search).has('preview');
  const frame = $('#frame');
  const statusSlot = $('.status-slot');
  const statusColumn = $('.status-column');
  const dockNav = $('.dock nav');
  const dockIndicator = $('.dock-indicator');
  const panels = { home: $('#mapView'), map: $('#mapView'), music: $('#musicView'),
    settings: $('#settingsView') };
  const allPanels = [...new Set(Object.values(panels))];
  const compactPortrait = matchMedia('(orientation: portrait) and (max-width: 720px)');
  const connection = $('#connection');
  const seekBars = $$('.seek:not(.volume-control)');
  const volume = $('#appVolume');
  const volumeArea = volume.closest('.volume-row');
  const actionButtons = $$('[data-action]');
  const fluid = window.createCoverFluid($('.fluid'), (message) => { $('#engineStatus').textContent = message; });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const isDesktopHost = ['127.0.0.1', 'localhost'].includes(location.hostname);
  let media = { status: 'starting' };
  let receivedAt = 0, dragging = null, dragPointer = null, activeCover = '';
  let socket = null, retry = null, toastTimer = null, splitTimer = null, commandId = 0;
  let connected = false, address = '', setupUrl = '', currentView = '', qrTarget = 'setup';
  let relayActive = false, relayPollTimer = null, lastRelayData = null;
  let progressTimer = null;
  let lastFirewall = null;
  let seekPending = null, seekTimer = null;
  let volumeDrag = null, volumePending = null, volumeQueued = null;
  let volumeInFlight = null, volumeTimer = null, lastVolumeSend = -Infinity;
  let transitionToken = 0, activeAnimations = [], activeFlight = null;
  const pending = new Map();
  const tr = (key, vars) => window.simplayI18n?.t(key, vars) ?? key;
  const renderTelemetry = window.createTelemetryDisplay(frame);
  const gameMap = window.createGameMap();
  let setupUI = null;

  function icon(el, name) {
    window.renderSimplayIcon?.(el, name);
  }

  function notify(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    toast.setAttribute('aria-hidden', 'false');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      toast.setAttribute('aria-hidden', 'true');
    }, 2500);
  }

  function clock() {
    $('#clock').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }

  function syncDockIndicator(instant = false) {
    if (!dockIndicator) return;
    const active = dockNav.querySelector('button[aria-current="page"]');
    if (!active) {
      dockNav.classList.remove('has-indicator');
      return;
    }
    const navRect = dockNav.getBoundingClientRect();
    const btnRect = active.getBoundingClientRect();
    if (!btnRect.width || !btnRect.height) return;
    const x = btnRect.left - navRect.left;
    const y = btnRect.top - navRect.top;
    if (instant) dockIndicator.style.transition = 'none';
    dockIndicator.style.width = btnRect.width + 'px';
    dockIndicator.style.height = btnRect.height + 'px';
    dockIndicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (instant) {
      void dockIndicator.offsetWidth;
      dockIndicator.style.removeProperty('transition');
    }
    dockNav.classList.add('has-indicator');
  }

  function setPanelState(panel, state) {
    panel.dataset.state = state;
    const active = state === 'active';
    panel.inert = !active;
    if (active) panel.removeAttribute('aria-hidden');
    else panel.setAttribute('aria-hidden', 'true');
  }

  function measureStatusWidth() {
    if (compactPortrait.matches) return 0;
    return Math.round(statusSlot.getBoundingClientRect().width);
  }

  function syncStatusMetrics(animateMap = false) {
    const w = measureStatusWidth();
    frame.style.setProperty('--status-w', w + 'px');
    const splitHome = frame.dataset.split === 'home';
    gameMap.setHomeInset?.(splitHome ? w : 0, animateMap);
  }

  new ResizeObserver(() => {
    if (!frame.classList.contains('is-split-sliding')) syncStatusMetrics(false);
  }).observe(statusSlot);
  compactPortrait.addEventListener('change', () => syncStatusMetrics(false));

  function clearFlight() {
    $('.mini-cover')?.classList.remove('is-flight-hidden');
    $('.full-cover')?.classList.remove('is-flight-hidden');
    if (activeFlight) {
      activeFlight.anim?.cancel();
      activeFlight.el?.remove();
      activeFlight = null;
    }
  }

  function cancelActiveTransition() {
    transitionToken += 1;
    clearTimeout(splitTimer);
    splitTimer = null;
    frame.classList.remove('is-split-sliding');
    for (const anim of activeAnimations) {
      try { anim.cancel(); } catch (_) {}
    }
    activeAnimations = [];
    clearFlight();
    fluid.setTransitioning?.(false);
    gameMap.setTransitioning?.(false);
    for (const panel of allPanels) {
      if (panel.dataset.state === 'leaving') setPanelState(panel, 'inactive');
    }
  }

  function runAnim(el, keyframes, options) {
    if (!el) return null;
    const anim = el.animate(keyframes, options);
    activeAnimations.push(anim);
    return anim;
  }

  function startCoverFlight(fromEl, toEl, fromRect, toRect, toMusic, spring) {
    if (!fromEl || !toEl || !fromRect || !toRect) return null;
    if (fromRect.width <= 1 || toRect.width <= 1) return null;
    const movingCover = document.createElement('div');
    movingCover.className = 'cover-flight';
    movingCover.setAttribute('aria-hidden', 'true');
    for (const child of fromEl.childNodes) {
      const clone = child.cloneNode(true);
      if (clone.tagName === 'IMG' && child.classList?.contains('loaded')) clone.classList.add('loaded');
      movingCover.append(clone);
    }
    Object.assign(movingCover.style, {
      left: toRect.left + 'px',
      top: toRect.top + 'px',
      width: toRect.width + 'px',
      height: toRect.height + 'px',
    });
    document.body.append(movingCover);
    fromEl.classList.add('is-flight-hidden');
    toEl.classList.add('is-flight-hidden');

    const dx = fromRect.left - toRect.left;
    const dy = fromRect.top - toRect.top;
    const sx = fromRect.width / toRect.width;
    const sy = fromRect.height / toRect.height;
    const startShadow = toMusic ? '0 4px 12px rgba(0,0,0,0.28)' : '0 14px 44px rgba(6,9,8,0.42)';
    const endShadow = toMusic ? '0 14px 44px rgba(6,9,8,0.42)' : '0 4px 12px rgba(0,0,0,0.28)';

    const anim = runAnim(movingCover, [
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, boxShadow: startShadow, opacity: 1 },
      { transform: 'translate3d(0, 0, 0) scale(1, 1)', boxShadow: endShadow, opacity: 1 },
    ], { duration: 380, easing: spring, fill: 'forwards' });
    activeFlight = { el: movingCover, anim };
    return anim.finished;
  }

  function view(name) {
    if (name === currentView) return;
    const prevView = currentView;
    const firstPaint = !prevView;
    cancelActiveTransition();
    const token = ++transitionToken;

    const prevPanel = prevView ? panels[prevView] : null;
    const nextPanel = panels[name];
    const samePanel = Boolean(prevPanel && prevPanel === nextPanel);
    const animate = !firstPaint && !motion.matches && typeof frame.animate === 'function';
    const toMusic = animate && (prevView === 'home' || prevView === 'map') && name === 'music';
    const fromMusic = animate && prevView === 'music' && (name === 'home' || name === 'map');
    const spring = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const outEase = 'cubic-bezier(0.25, 0.1, 0.25, 1)';

    // Capture source cover rect BEFORE mutating split/view (no layout-flashing measureFinalRect needed!).
    const flightFrom = (toMusic || fromMusic)
      ? (toMusic ? $('.mini-cover') : $('.full-cover'))?.getBoundingClientRect()
      : null;

    currentView = name;
    frame.dataset.view = name;
    window.dispatchEvent(new CustomEvent('simplay:view-change', { detail: name }));
    statusSlot.inert = name !== 'home';
    if (name !== 'home') statusSlot.setAttribute('aria-hidden', 'true');
    else statusSlot.removeAttribute('aria-hidden');

    for (const button of $$('.dock nav button')) {
      if (button.dataset.view === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    syncDockIndicator(firstPaint);

    // 1) Initial paint or reduced motion: snap cleanly
    if (!animate) {
      frame.dataset.split = name === 'home' ? 'home' : 'full';
      syncStatusMetrics(false);
      for (const panel of allPanels) setPanelState(panel, panel === nextPanel ? 'active' : 'inactive');
      fluid.show(name === 'music');
      gameMap.show(name === 'home' || name === 'map');
      return;
    }

    // 2) Home <-> Map: silky 60fps GPU slide of status column, clip-path, chrome & WebGL camera padding (0 map.resize!)
    if (samePanel) {
      const targetSplit = name === 'home' ? 'home' : 'full';
      for (const panel of allPanels) setPanelState(panel, panel === nextPanel ? 'active' : 'inactive');
      fluid.show(false);
      gameMap.show(true);
      frame.style.setProperty('--status-w', measureStatusWidth() + 'px');
      frame.classList.add('is-split-sliding');
      void frame.offsetWidth;
      frame.dataset.split = targetSplit;
      syncStatusMetrics(true);
      splitTimer = setTimeout(() => {
        if (token !== transitionToken) return;
        splitTimer = null;
        frame.classList.remove('is-split-sliding');
      }, 400);
      return;
    }

    // 3) Cross-panel transitions (Home/Map <-> Music/Settings, Music <-> Settings)
    const enteringMapFamily = name === 'home' || name === 'map';
    const finished = [];

    if (enteringMapFamily) {
      // Outgoing overlay (Music or Settings, z-index 4) stays solid on top while we silently prepare Home/Map beneath it!
      frame.dataset.split = name === 'home' ? 'home' : 'full';
      syncStatusMetrics(false);
      for (const panel of allPanels) {
        if (panel === nextPanel) setPanelState(panel, 'active');
        else if (panel === prevPanel) setPanelState(panel, 'leaving');
        else setPanelState(panel, 'inactive');
      }
      gameMap.show(true);

      if (fromMusic) {
        const flightTo = $('.mini-cover')?.getBoundingClientRect();
        const flightDone = startCoverFlight($('.full-cover'), $('.mini-cover'), flightFrom, flightTo, false, spring);
        if (flightDone) finished.push(flightDone);
        finished.push(
          runAnim(prevPanel, [
            { opacity: 1 },
            { opacity: 0 },
          ], { duration: 280, easing: outEase, fill: 'forwards' }).finished,
          runAnim($('.music-view .music-details'), [
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0, transform: 'translate3d(0, 12px, 0)' },
          ], { duration: 220, easing: outEase, fill: 'forwards' }).finished,
        );
      } else {
        // Settings -> Home / Map: smoothly lower & fade out Settings revealing Map underneath
        finished.push(
          runAnim(prevPanel, [
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
          ], { duration: 250, easing: outEase, fill: 'forwards' }).finished,
        );
      }
      if (name === 'home') {
        finished.push(
          runAnim(statusColumn, [
            { opacity: 0.25, transform: 'translate3d(-16px, 0, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 340, easing: spring, fill: 'both' }).finished,
        );
      }
    } else {
      // Entering Music or Settings (z-index 5 on top of outgoing panel — keep outgoing split rock-solid underneath!)
      for (const panel of allPanels) {
        if (panel === nextPanel) setPanelState(panel, 'active');
        else if (panel === prevPanel) setPanelState(panel, 'leaving');
        else setPanelState(panel, 'inactive');
      }
      if (name === 'music') fluid.show(true);

      if (toMusic) {
        const flightTo = $('.full-cover')?.getBoundingClientRect();
        const flightDone = startCoverFlight($('.mini-cover'), $('.full-cover'), flightFrom, flightTo, true, spring);
        if (flightDone) finished.push(flightDone);
        finished.push(
          runAnim(nextPanel, [
            { opacity: 0 },
            { opacity: 1 },
          ], { duration: 310, easing: outEase, fill: 'both' }).finished,
          runAnim($('.music-view .view-header'), [
            { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 360, delay: 40, easing: spring, fill: 'both' }).finished,
          runAnim($('.music-view .music-details'), [
            { opacity: 0, transform: 'translate3d(0, 18px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 380, delay: 50, easing: spring, fill: 'both' }).finished,
        );
      } else if (name === 'music') {
        // Settings -> Music
        finished.push(
          runAnim(nextPanel, [
            { opacity: 0 },
            { opacity: 1 },
          ], { duration: 300, easing: outEase, fill: 'both' }).finished,
          runAnim($('.music-view .view-header'), [
            { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 340, delay: 30, easing: spring, fill: 'both' }).finished,
          runAnim($('.music-view .music-details'), [
            { opacity: 0, transform: 'translate3d(0, 16px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 360, delay: 40, easing: spring, fill: 'both' }).finished,
        );
      } else {
        // Home / Map / Music -> Settings: smooth upward spring reveal on top (no scale on WebGL!)
        finished.push(
          runAnim(nextPanel, [
            { opacity: 0, transform: 'translate3d(0, 16px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ], { duration: 320, easing: spring, fill: 'both' }).finished,
        );
      }
    }

    Promise.allSettled(finished).then(() => {
      if (token !== transitionToken) return;
      if (prevPanel && prevPanel !== nextPanel) setPanelState(prevPanel, 'inactive');
      clearFlight();
      if (name !== 'music') fluid.show(false);
      if (!enteringMapFamily) {
        gameMap.show(false);
        frame.dataset.split = 'full';
        syncStatusMetrics(false);
      }
      for (const anim of activeAnimations) {
        try { anim.cancel(); } catch (_) {}
      }
      activeAnimations = [];
      fluid.setTransitioning?.(false);
      gameMap.setTransitioning?.(false);
    });
  }

  function persisted(key, values, fallback) {
    try {
      const value = localStorage.getItem('simplay_' + key);
      return values.includes(value) ? value : fallback;
    } catch (_) { return fallback; }
  }

  function applyFluidSetting(value) {
    try { localStorage.setItem('simplay_fluid', value); } catch (_) {}
    for (const button of $$('button[data-fluid]')) {
      button.setAttribute('aria-pressed', button.dataset.fluid === value);
    }
    fluid.mode(value);
  }

  async function loadDesktopWindowPrefs() {
    const api = window.pywebview?.api;
    if (!api) return;
    if (api.get_volume_restore) {
      const button = $('#volumeRestore');
      try {
        button.setAttribute('aria-checked', String(await api.get_volume_restore()));
        $('#volumeRestoreRow').hidden = false;
      } catch (_) {}
    }
    if (api.get_always_on_top) {
      const onTopBtn = $('#alwaysOnTopToggle');
      const onTopRow = $('#onTopRow');
      try {
        const active = Boolean(await api.get_always_on_top());
        onTopBtn?.setAttribute('aria-checked', String(active));
        if (onTopRow) onTopRow.hidden = false;
      } catch (_) {}
    }
  }

  function setConnection(online) {
    connected = online;
    connection.dataset.status = online ? 'online' : 'offline';
    connection.title = online ? tr('conn.online') : tr('conn.offline');
  }

  function cover(src, live) {
    if (activeCover !== src) {
      activeCover = src;
      for (const img of $$('.cover img')) {
        img.classList.remove('loaded');
        if (src) img.src = src;
        else img.removeAttribute('src');
      }
    }
    fluid.cover(src, live);
  }

  function displayTime(value) {
    if (!Number.isFinite(value)) return '--:--';
    const whole = Math.max(0, Math.floor(value));
    const min = Math.floor(whole / 60);
    return min + ':' + String(whole % 60).padStart(2, '0');
  }

  function clearSeekPending() {
    clearTimeout(seekTimer);
    seekTimer = null;
    seekPending = null;
  }

  function estimatedPosition() {
    if (seekPending && seekPending.track === media.track_key) {
      const elapsed = (connected || preview) && media.playing ? (performance.now() - seekPending.at) / 1000 : 0;
      const position = seekPending.value + elapsed * (media.rate ?? 1);
      return media.duration > 0 ? Math.min(media.duration, position) : position;
    }
    if (!Number.isFinite(media.position)) return null;
    const stamp = (connected || preview) && media.playing ? (performance.now() - receivedAt) / 1000 : 0;
    const position = media.position + stamp * (media.rate ?? 1);
    return media.duration > 0 ? Math.min(media.duration, position) : position;
  }

  function renderProgress() {
    const position = dragging ? Number(dragging.value) : estimatedPosition();
    const duration = media.duration || 0;
    for (const bar of seekBars) {
      if (bar !== dragging) bar.value = duration ? position ?? 0 : 0;
      bar.style.setProperty('--progress', (duration ? (position ?? 0) / duration * 100 : 0) + '%');
      bar.setAttribute('aria-valuetext', position === null ? '进度未知' : displayTime(position));
    }
    $('#elapsed').textContent = displayTime(position);
    $('#remaining').textContent = duration ? '-' + displayTime(duration - (position ?? 0)) : '--:--';
  }

  function renderVolume() {
    const available = (connected || preview) && Number.isFinite(media.volume);
    const browserSource = ['Chrome', 'Edge', 'Firefox'].includes(media.source);
    volume.disabled = !available;
    volume.title = available ? media.source + ' ' + tr('music.app_volume')
      : browserSource ? tr('music.vol_browser_unsupported') : tr('music.vol_no_session');
    const desired = volumeQueued || volumePending;
    const current = desired?.track === media.track_key ? desired?.value ?? media.volume : media.volume;
    volume.value = available ? Math.round(current * 100) : 0;
    volume.style.setProperty('--progress', volume.value + '%');
    $('#volumeValue').textContent = available ? volume.value + '%' : '—';
  }

  function queueVolume(value, track) {
    if (!track || track !== media.track_key || volume.disabled) return;
    if (preview) {
      send('volume', value);
      return;
    }
    volumeQueued = { value, track };
    renderVolume();
    flushVolume();
  }

  function flushVolume() {
    if (!volumeQueued || volumeInFlight !== null || volumeTimer !== null) return;
    const delay = 50 - (performance.now() - lastVolumeSend);
    if (delay > 0) {
      volumeTimer = setTimeout(() => {
        volumeTimer = null;
        flushVolume();
      }, delay);
      return;
    }
    const request = volumeQueued;
    volumeQueued = null;
    if (request.track !== media.track_key || volume.disabled) return;
    const id = send('volume', request.value);
    if (id) {
      volumeInFlight = id;
      volumePending = { ...request, id };
      lastVolumeSend = performance.now();
    }
    renderVolume();
  }

  function render() {
    const live = media.status === 'media';
    panels.music.dataset.playback = live && !media.playing ? 'paused' : 'playing';
    const messages = {
      idle: tr('music.idle'),
      unavailable: tr('music.unavailable'),
      starting: tr('music.starting'),
      offline: tr('music.offline'),
    };
    const title = live ? media.title : messages[media.status] || tr('music.idle');
    for (const el of $$('.song-title')) { el.textContent = title; el.title = title; }
    for (const el of $$('.song-artist')) {
      const subtitle = live ? media.artist : '';
      el.textContent = subtitle;
      el.title = subtitle;
      el.hidden = !subtitle;
    }
    $('#musicSource').textContent = live ? media.source : 'SimPlay';
    const shuffle = $('[data-action="shuffle"]');
    const repeat = $('[data-action="repeat"]');
    shuffle.setAttribute('aria-pressed', media.shuffle === true);
    repeat.setAttribute('aria-pressed', ['list', 'track'].includes(media.repeat));
    repeat.title = ({ list: tr('music.repeat_list'), track: tr('music.repeat_track') })[media.repeat] || tr('music.repeat_off');
    repeat.setAttribute('aria-label', repeat.title);
    icon(repeat, media.repeat === 'track' ? 'Repeat1' : 'Repeat');
    for (const button of actionButtons) {
      const action = button.dataset.action;
      button.disabled = (!connected && !preview) || !media.controls?.[action];
      if (action === 'toggle_play') {
        button.title = media.playing ? tr('music.pause') : tr('music.play');
        button.setAttribute('aria-label', button.title);
        icon(button, media.playing ? 'Pause' : 'Play');
      }
    }
    for (const bar of seekBars) {
      bar.disabled = (!connected && !preview) || !media.controls?.seek;
      bar.max = media.duration || 1;
    }
    cover(live ? media.cover || '' : '', live);
    renderProgress();
    renderVolume();
    syncProgressTimer();
  }

  function syncProgressTimer() {
    const shouldTick = !relayActive && !document.hidden && media.status === 'media' && media.playing;
    if (shouldTick && progressTimer === null) {
      progressTimer = setInterval(() => {
        if (!relayActive && !document.hidden && media.status === 'media' && media.playing && !dragging
            && (currentView === 'music' || currentView === 'home' || currentView === 'map')) {
          renderProgress();
        }
      }, 150);
    } else if (!shouldTick && progressTimer !== null) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }

  function updateMedia(next) {
    if (next.track_key !== media.track_key || !next.controls?.seek) {
      dragging = null;
      dragPointer = null;
      clearSeekPending();
    } else if (seekPending && Number.isFinite(next.position) &&
        Math.abs(next.position - seekPending.value) <= 1.5) {
      clearSeekPending();
    }
    if (volumePending && (next.track_key !== volumePending.track ||
        Math.abs(next.volume - volumePending.value) < .005)) volumePending = null;
    if (volumeQueued && volumeQueued.track !== next.track_key) volumeQueued = null;
    media = next;
    receivedAt = performance.now();
    render();
  }

  function send(action, value = null) {
    if (preview) {
      const next = { ...media, position: estimatedPosition() ?? 0 };
      if (action === 'toggle_play') next.playing = !media.playing;
      else if (action === 'seek') next.position = value;
      else if (action === 'volume') next.volume = value;
      else if (action === 'shuffle') next.shuffle = value;
      else if (action === 'repeat') next.repeat = ({ off: 'list', list: 'track', track: 'off' })[media.repeat];
      else if (action === 'next' || action === 'prev') {
        next.track_key = media.track_key === 'preview-1' ? 'preview-2' : 'preview-1';
        next.title = next.track_key === 'preview-1' ? 'Midnight Drive' : 'After the Rain';
        next.position = 0;
      }
      updateMedia(next);
      return null;
    }
    if (!connected || socket?.readyState !== WebSocket.OPEN) return;
    const id = ++commandId;
    const timer = setTimeout(() => {
      pending.delete(id);
      if (volumeInFlight === id) {
        volumeInFlight = null;
        volumeQueued = null;
      }
      if (volumePending?.id === id) {
        volumePending = null;
        renderVolume();
      }
      if (seekPending?.id === id) {
        clearSeekPending();
      }
      notify(tr('toast.timeout'));
      renderProgress();
    }, 4500);
    pending.set(id, timer);
    socket.send(JSON.stringify({ type: 'cmd', id, action, value, track_key: media.track_key }));
    return id;
  }

  function setupSocket() {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let mediaRevision = -1;
    let routeRevision = -1;
    socket = new WebSocket(scheme + '//' + location.host + '/ws');
    socket.onopen = () => { setConnection(true); render(); };
    socket.onmessage = ({ data }) => {
      let payload;
      try { payload = JSON.parse(data); } catch (_) { return; }
      if (payload.type === 'state') {
        renderTelemetry(payload.telemetry);
        if ('route' in payload && payload.route_revision !== routeRevision) {
          routeRevision = payload.route_revision;
          gameMap.setRoute?.(payload.route);
        }
        gameMap.update(payload.telemetry);
        if (payload.media && payload.media_revision !== mediaRevision) {
          mediaRevision = payload.media_revision;
          updateMedia(payload.media);
        }
      }
      if (payload.type === 'command_result' && pending.has(payload.id)) {
        clearTimeout(pending.get(payload.id));
        pending.delete(payload.id);
        if (volumeInFlight === payload.id) {
          volumeInFlight = null;
          if (!payload.ok) volumeQueued = null;
          else flushVolume();
        }
        if (volumePending?.id === payload.id) {
          if (!payload.ok) volumePending = null;
          else {
            const request = volumePending;
            setTimeout(() => {
              if (volumePending === request) {
                volumePending = null;
                renderVolume();
              }
            }, 1250);
          }
          renderVolume();
        }
        if (seekPending?.id === payload.id) {
          if (!payload.ok) {
            clearSeekPending();
            renderProgress();
          } else {
            const request = seekPending;
            clearTimeout(seekTimer);
            seekTimer = setTimeout(() => {
              if (seekPending === request) {
                clearSeekPending();
                renderProgress();
              }
            }, 1500);
          }
        }
        if (!payload.ok) notify(tr('toast.cmd_failed'));
      }
    };
    socket.onclose = () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      clearTimeout(volumeTimer);
      volumeTimer = volumeInFlight = volumeQueued = volumePending = null;
      clearSeekPending();
      setConnection(false);
      socket = null;
      if (relayActive) return;
      updateMedia({ status: 'offline' });
      renderTelemetry({ status: 'offline' });
      gameMap.setRoute?.(null);
      gameMap.update();
      retry = setTimeout(connect, 1400);
    };
  }

  function renderLanQr() {
    const panel = $('#lanQrPanel');
    const canvas = $('#lanQrCanvas');
    const hint = $('#lanQrHint');
    const urlEl = $('#lanQrUrl');
    const url = qrTarget === 'direct' ? (address || setupUrl) : (setupUrl || address);
    const hintText = qrTarget === 'direct' ? tr('settings.lan_qr_hint_direct') : tr('settings.lan_qr_hint_setup');
    if (panel && !panel.hidden) {
      for (const btn of $$('[data-qr-target]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.qrTarget === qrTarget));
      }
      if (hint) hint.textContent = hintText;
      if (urlEl) urlEl.textContent = url || '';
      if (url && canvas) window.renderSimplayQR?.(canvas, url);
    }
    const relayOverlay = $('#relayOverlay');
    if (relayOverlay && !relayOverlay.hidden) {
      for (const btn of $$('[data-relay-qr]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.relayQr === qrTarget));
      }
      const rHint = $('#relayQrHint');
      const rUrl = $('#relayQrUrl');
      const rCanvas = $('#relayQrCanvas');
      if (rHint) rHint.textContent = hintText;
      if (rUrl) rUrl.textContent = url || '';
      if (url && rCanvas) window.renderSimplayQR?.(rCanvas, url);
    }
  }

  function renderFirewall(data) {
    lastFirewall = data;
    const allowed = Boolean(data?.allowed);
    const show = Boolean(data?.desktop && data?.supported);
    const text = allowed
      ? tr('settings.fw_allowed', { http: data.http_port, https: data.https_port })
      : tr('settings.fw_blocked');
    for (const [rowId, iconId, textId, btnId] of [
      ['#firewallRow', '#firewallIcon', '#firewallStatus', '#allowFirewallBtn'],
      ['#relayFirewallRow', '#relayFirewallIcon', '#relayFirewallText', '#relayFirewallBtn'],
    ]) {
      const row = $(rowId);
      const iconEl = $(iconId);
      const textEl = $(textId);
      const btn = $(btnId);
      if (!row || !textEl || !btn) continue;
      if (!show) {
        row.hidden = true;
        continue;
      }
      row.hidden = false;
      row.dataset.state = allowed ? 'allowed' : 'blocked';
      icon(iconEl, allowed ? 'ShieldCheck' : 'ShieldAlert');
      textEl.textContent = text;
      btn.hidden = allowed;
      btn.textContent = tr('settings.fw_allow_btn');
    }
  }

  function renderRelayStatus(data) {
    lastRelayData = data;
    const devVal = $('#relayDevicesValue');
    const devIps = $('#relayDevicesIps');
    const gameVal = $('#relayGameValue');
    const gameSub = $('#relayGameSub');
    if (!devVal || !gameVal) return;
    const count = Number(data?.external_clients) || 0;
    devVal.textContent = count > 0 ? tr('relay.devices_count', { count }) : tr('relay.devices_none');
    if (devIps) devIps.textContent = Array.isArray(data?.external_ips) && data.external_ips.length
      ? data.external_ips.join(' · ') : '';
    const gStatus = data?.game_status || 'disconnected';
    const gName = data?.game === 'ets2' ? tr('game.ets2') : data?.game === 'ats' ? tr('game.ats') : tr('game.both');
    if (gStatus === 'connected' || gStatus === 'paused') {
      gameVal.textContent = gName
        + (data?.simulated ? ' · ' + tr('card.simulated') : '')
        + (gStatus === 'paused' ? ' · ' + tr('card.paused') : '');
      if (gameSub) gameSub.textContent = tr('conn.online');
    } else {
      gameVal.textContent = gStatus === 'waiting' ? tr('card.empty_waiting') : tr('card.empty_disconnected');
      if (gameSub) gameSub.textContent = gName;
    }
  }

  async function pollRelayStatus() {
    if (!relayActive || document.hidden) return;
    try {
      const res = await fetch('/api/relay/status', { cache: 'no-store' });
      if (!res.ok) return;
      renderRelayStatus(await res.json());
    } catch (_) {}
  }

  async function fetchServerInfo() {
    const reply = await fetch('/api/info', { cache: 'no-store' });
    if (!reply.ok) throw new Error('Unavailable');
    const info = await reply.json();
    address = info.lan_url || '';
    setupUrl = info.setup_url || '';
    $('#version').textContent = info.version;
    $('#lanRow').hidden = !address;
    $('#lanAddress').textContent = address;
    $('#mobileSetupLink').href = location.protocol === 'https:' ? setupUrl || '/setup' : '/setup';
    renderLanQr();
    return info;
  }

  async function enterRelayMode({ silent = false, initial = false } = {}) {
    if (!isDesktopHost) return;
    relayActive = true;
    clearTimeout(retry);
    retry = null;
    if (socket) {
      try { socket.close(); } catch (_) {}
      socket = null;
    }
    syncProgressTimer();
    cancelActiveTransition();
    gameMap.destroy?.();
    fluid.destroy?.();
    frame.hidden = true;
    const overlay = $('#relayOverlay');
    if (overlay) overlay.hidden = false;
    if (initial || !address) {
      try { await fetchServerInfo(); } catch (_) {}
      loadFirewallStatus();
    }
    renderLanQr();
    if (lastFirewall) renderFirewall(lastFirewall);
    pollRelayStatus();
    if (relayPollTimer === null) {
      relayPollTimer = setInterval(pollRelayStatus, 2200);
    }
    if (!silent) notify(tr('toast.relay_on'));
  }

  function exitRelayMode() {
    if (!relayActive) return;
    relayActive = false;
    if (relayPollTimer !== null) {
      clearInterval(relayPollTimer);
      relayPollTimer = null;
    }
    const overlay = $('#relayOverlay');
    if (overlay) overlay.hidden = true;
    frame.hidden = false;
    currentView = '';
    view('home');
    render();
    connect();
    notify(tr('toast.relay_off'));
  }

  async function loadFirewallStatus() {
    try {
      const res = await fetch('/api/network/firewall', { cache: 'no-store' });
      if (!res.ok) return;
      renderFirewall(await res.json());
    } catch (_) {}
  }

  async function connect() {
    if (relayActive) return;
    clearTimeout(retry);
    try {
      await fetchServerInfo();
      if (relayActive) return;
      setupSocket();
      setupUI?.check();
      loadSimStatus();
      loadFirewallStatus();
    } catch (_) {
      setConnection(false);
      updateMedia({ status: 'offline' });
      renderTelemetry({ status: 'offline' });
      gameMap.setRoute?.(null);
      gameMap.update();
      retry = setTimeout(connect, 1800);
    }
  }

  async function copyAddress() {
    if (!address) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(address);
      notify(tr('toast.copied'));
    } catch (_) {
      const field = document.createElement('textarea');
      field.className = 'clipboard-field';
      field.value = address;
      field.readOnly = true;
      document.body.append(field);
      field.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (_) {}
      field.remove();
      notify(copied ? tr('toast.copied') : tr('toast.copy_failed'));
    }
  }

  for (const el of $$('[data-icon]')) icon(el, el.dataset.icon);
  setupUI = window.createSetupUI?.({ onMapsUpdated: () => gameMap.reload(), notify }) || null;
  let dockPressed = null, dockPressAt = 0, dockPressTimer = null;
  function clearDockPress() {
    clearTimeout(dockPressTimer);
    dockPressTimer = null;
    if (dockPressed) {
      dockPressed.classList.remove('is-pressed');
      dockPressed = null;
    }
    dockNav.classList.remove('is-pressing-active');
  }
  function releaseDockPress() {
    if (!dockPressed) return;
    const remain = Math.max(0, 95 - (performance.now() - dockPressAt));
    clearTimeout(dockPressTimer);
    if (!remain) clearDockPress();
    else dockPressTimer = setTimeout(clearDockPress, remain);
  }
  for (const button of $$('.dock nav button')) {
    button.addEventListener('pointerdown', (event) => {
      if (button.disabled || !event.isPrimary || event.button > 0) return;
      clearDockPress();
      dockPressed = button;
      dockPressAt = performance.now();
      button.classList.add('is-pressed');
      if (button.getAttribute('aria-current') === 'page') {
        dockNav.classList.add('is-pressing-active');
      }
    });
    button.addEventListener('click', () => view(button.dataset.view));
  }
  document.addEventListener('pointerup', releaseDockPress);
  document.addEventListener('pointercancel', releaseDockPress);
  window.addEventListener('blur', clearDockPress);
  if (typeof ResizeObserver === 'function') {
    const dockObserver = new ResizeObserver(() => syncDockIndicator(true));
    dockObserver.observe(dockNav);
    for (const button of $$('.dock nav button')) dockObserver.observe(button);
  }
  window.addEventListener('resize', () => syncDockIndicator(true));
  $('#musicSettings').addEventListener('click', () => view('settings'));
  window.addEventListener('simplay:open-map', () => view('map'));
  $('#copyAddress').addEventListener('click', copyAddress);
  for (const entry of $$('.mini-cover, .mini-song')) entry.addEventListener('click', () => view('music'));
  function dragVolume(event) {
    if (volumeDrag?.pointer !== event.pointerId || volumeDrag.track !== media.track_key) return;
    const { left, width } = volume.getBoundingClientRect();
    if (!width) return;
    const value = Math.round(Math.max(0, Math.min(1, (event.clientX - left) / width)) * 100);
    if (value !== volume.valueAsNumber) queueVolume(value / 100, volumeDrag.track);
  }
  volumeArea.addEventListener('pointerdown', (event) => {
    if (volume.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    if (event.pointerType === 'mouse') volume.focus({ preventScroll: true });
    volumeDrag = { pointer: event.pointerId, track: media.track_key };
    volumeArea.setPointerCapture(event.pointerId);
    volume.classList.add('is-dragging');
    dragVolume(event);
  });
  function finishVolumeDrag(event) {
    if (volumeDrag?.pointer !== event.pointerId) return;
    volumeDrag = null;
    volume.classList.remove('is-dragging');
  }
  volumeArea.addEventListener('pointermove', dragVolume);
  volumeArea.addEventListener('pointerup', (event) => {
    dragVolume(event);
    finishVolumeDrag(event);
  });
  volumeArea.addEventListener('lostpointercapture', finishVolumeDrag);
  volume.addEventListener('input', () => queueVolume(volume.valueAsNumber / 100, media.track_key));
  for (const button of actionButtons) button.addEventListener('click', () => {
    send(button.dataset.action, button.dataset.action === 'shuffle' ? media.shuffle !== true : null);
  });
  for (const img of $$('.cover img')) {
    img.addEventListener('load', () => img.classList.add('loaded'));
    img.addEventListener('error', () => img.classList.remove('loaded'));
  }
  for (const bar of seekBars) {
    bar.addEventListener('pointerdown', (event) => { dragging = bar; dragPointer = event.pointerId; });
    bar.addEventListener('input', () => {
      if (dragPointer !== null) renderProgress();
    });
    bar.addEventListener('change', () => {
      const target = Number(bar.value);
      const id = send('seek', target);
      if (id) {
        clearSeekPending();
        seekPending = { id, value: target, track: media.track_key, at: performance.now() };
        renderProgress();
      }
    });
  }
  function stopDrag(event) {
    if (event.pointerId !== dragPointer) return;
    dragging = null;
    dragPointer = null;
  }
  document.addEventListener('pointerup', stopDrag);
  document.addEventListener('pointercancel', stopDrag);
  window.addEventListener('blur', () => { dragging = null; dragPointer = null; });
  document.addEventListener('keydown', (event) => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        !$('#setupModal')?.hidden ||
        event.target.closest('button, input, textarea, select, a, [contenteditable]')) return;
    const action = ({ Space: 'toggle_play', ArrowLeft: 'prev', ArrowRight: 'next' })[event.code];
    if (action && media.controls?.[action]) {
      event.preventDefault();
      send(action);
    }
  });

  const fluidButtons = $$('button[data-fluid]');
  applyFluidSetting(persisted('fluid', fluidButtons.map((button) => button.dataset.fluid), motion.matches ? 'static' : 'best'));
  for (const button of fluidButtons) {
    button.addEventListener('click', () => applyFluidSetting(button.dataset.fluid));
  }
  const simModeRow = $('#simModeRow');
  const simModeToggle = $('#simModeToggle');
  const simScenario = $('#simScenario');
  const simModeStatus = $('#simModeStatus');
  let simBusy = false;

  function renderSimControls(data) {
    if (!simModeRow || !simModeToggle || !simScenario) return;
    if (!data?.desktop) {
      simModeRow.hidden = true;
      return;
    }
    simModeRow.hidden = false;
    const enabled = Boolean(data.enabled);
    simModeToggle.setAttribute('aria-checked', String(enabled));
    if (data.scenario) simScenario.value = data.scenario;
    if (simModeStatus) {
      simModeStatus.textContent = enabled
        ? tr('settings.sim_desc_on')
        : tr('settings.sim_desc_off');
    }
  }

  async function loadSimStatus() {
    try {
      const res = await fetch('/api/sim/status', { cache: 'no-store' });
      if (!res.ok) return;
      renderSimControls(await res.json());
    } catch (_) {}
  }

  async function updateSimMode(patch, message) {
    if (simBusy) return;
    simBusy = true;
    simModeToggle.disabled = simScenario.disabled = true;
    try {
      const res = await fetch('/api/sim/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      renderSimControls(data);
      if (message) notify(message);
    } catch (_) {
      notify(tr('toast.sim_failed'));
    } finally {
      simBusy = false;
      simModeToggle.disabled = simScenario.disabled = false;
    }
  }

  simModeToggle?.addEventListener('click', () => {
    const next = simModeToggle.getAttribute('aria-checked') !== 'true';
    updateSimMode(
      { enabled: next, scenario: simScenario?.value || 'full_drive' },
      next ? tr('toast.sim_on') : tr('toast.sim_off'),
    );
  });
  simScenario?.addEventListener('change', () => {
    const enabled = simModeToggle?.getAttribute('aria-checked') === 'true';
    updateSimMode(
      { scenario: simScenario.value },
      enabled ? tr('toast.sim_switched') : '',
    );
  });

  const langSelect = $('#langSelect');
  const unitsSelect = $('#unitsSelect');
  const speedAlertToggle = $('#speedAlertToggle');
  const alwaysOnTopToggle = $('#alwaysOnTopToggle');
  const toggleQrBtn = $('#toggleQr');
  const lanQrPanel = $('#lanQrPanel');
  const allowFirewallBtn = $('#allowFirewallBtn');
  const relayModeRow = $('#relayModeRow');
  const relayAutoRow = $('#relayAutoRow');
  const enterRelayBtn = $('#enterRelayBtn');
  const exitRelayBtn = $('#exitRelayBtn');
  const relayAutoToggle = $('#relayAutoToggle');
  const relayCopyBtn = $('#relayCopyBtn');
  const relayFirewallBtn = $('#relayFirewallBtn');

  if (isDesktopHost && !preview) {
    if (relayModeRow) relayModeRow.hidden = false;
    if (relayAutoRow) relayAutoRow.hidden = false;
  }
  if (relayAutoToggle) {
    let autoRelay = false;
    try { autoRelay = localStorage.getItem('simplay_relay_autostart') === 'on'; } catch (_) {}
    relayAutoToggle.setAttribute('aria-checked', String(autoRelay));
    relayAutoToggle.addEventListener('click', () => {
      autoRelay = !autoRelay;
      try { localStorage.setItem('simplay_relay_autostart', autoRelay ? 'on' : 'off'); } catch (_) {}
      relayAutoToggle.setAttribute('aria-checked', String(autoRelay));
    });
  }
  enterRelayBtn?.addEventListener('click', () => enterRelayMode());
  exitRelayBtn?.addEventListener('click', () => exitRelayMode());
  relayCopyBtn?.addEventListener('click', copyAddress);
  for (const tab of $$('[data-relay-qr]')) {
    tab.addEventListener('click', () => {
      qrTarget = tab.dataset.relayQr;
      renderLanQr();
    });
  }

  async function requestAllowFirewall(triggerBtn) {
    if (!triggerBtn) return;
    triggerBtn.disabled = true;
    triggerBtn.textContent = tr('settings.fw_allowing');
    try {
      const res = await fetch('/api/network/firewall/allow', { method: 'POST' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      renderFirewall(data);
      if (data.ok) notify(tr('toast.fw_ok'));
      else if (data.cancelled) notify(tr('toast.fw_cancelled'));
      else notify(tr('toast.fw_failed'));
    } catch (_) {
      notify(tr('toast.fw_failed'));
    } finally {
      triggerBtn.disabled = false;
      triggerBtn.textContent = tr('settings.fw_allow_btn');
    }
  }

  if (langSelect && window.simplayI18n) {
    langSelect.value = window.simplayI18n.getLang();
    langSelect.addEventListener('change', () => window.simplayI18n.setLang(langSelect.value));
  }
  if (unitsSelect && window.simplayI18n) {
    unitsSelect.value = window.simplayI18n.getUnits();
    unitsSelect.addEventListener('change', () => window.simplayI18n.setUnits(unitsSelect.value));
  }
  if (speedAlertToggle) {
    let speedAlertOn = true;
    try { speedAlertOn = localStorage.getItem('simplay_speed_alert') !== 'off'; } catch (_) {}
    speedAlertToggle.setAttribute('aria-checked', String(speedAlertOn));
    speedAlertToggle.addEventListener('click', () => {
      speedAlertOn = !speedAlertOn;
      try { localStorage.setItem('simplay_speed_alert', speedAlertOn ? 'on' : 'off'); } catch (_) {}
      speedAlertToggle.setAttribute('aria-checked', String(speedAlertOn));
      window.dispatchEvent(new CustomEvent('simplay:speed-alert-change', { detail: speedAlertOn }));
    });
  }
  toggleQrBtn?.addEventListener('click', () => {
    if (!lanQrPanel) return;
    const nextOpen = lanQrPanel.hidden;
    lanQrPanel.hidden = !nextOpen;
    toggleQrBtn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen) renderLanQr();
  });
  for (const tab of $$('[data-qr-target]')) {
    tab.addEventListener('click', () => {
      qrTarget = tab.dataset.qrTarget;
      renderLanQr();
    });
  }
  allowFirewallBtn?.addEventListener('click', () => requestAllowFirewall(allowFirewallBtn));
  relayFirewallBtn?.addEventListener('click', () => requestAllowFirewall(relayFirewallBtn));
  alwaysOnTopToggle?.addEventListener('click', async () => {
    const next = alwaysOnTopToggle.getAttribute('aria-checked') !== 'true';
    alwaysOnTopToggle.disabled = true;
    try {
      if (!await window.pywebview?.api?.set_always_on_top?.(next)) throw new Error();
      alwaysOnTopToggle.setAttribute('aria-checked', String(next));
      notify(next ? tr('toast.ontop_on') : tr('toast.ontop_off'));
    } catch (_) {
      notify(tr('toast.ontop_failed'));
    } finally {
      alwaysOnTopToggle.disabled = false;
    }
  });

  window.addEventListener('simplay:lang-change', () => {
    setConnection(connected);
    render();
    renderLanQr();
    if (lastFirewall) renderFirewall(lastFirewall);
    if (lastRelayData) renderRelayStatus(lastRelayData);
    if (simModeStatus && simModeToggle) {
      const enabled = simModeToggle.getAttribute('aria-checked') === 'true';
      simModeStatus.textContent = enabled ? tr('settings.sim_desc_on') : tr('settings.sim_desc_off');
    }
  });
  window.simplayI18n?.applyDom();

  const restoreVolume = $('#volumeRestore');
  restoreVolume.addEventListener('click', async () => {
    const enabled = restoreVolume.getAttribute('aria-checked') !== 'true';
    restoreVolume.disabled = true;
    try {
      if (!await window.pywebview.api.set_volume_restore(enabled)) throw new Error();
      restoreVolume.setAttribute('aria-checked', String(enabled));
    } catch (_) {
      notify('未能保存音量恢复设置');
    } finally {
      restoreVolume.disabled = false;
    }
  });
  window.addEventListener('pywebviewready', loadDesktopWindowPrefs);
  loadDesktopWindowPrefs();
  document.addEventListener('visibilitychange', () => {
    syncProgressTimer();
    if (relayActive && !document.hidden) pollRelayStatus();
  });
  clock();
  setInterval(() => { if (!relayActive && !document.hidden) clock(); }, 1000);
  if (preview) {
    view(location.hash === '#home' ? 'home' : 'music');
    const artwork = document.createElement('script');
    artwork.src = 'preview-cover.js';
    artwork.onload = artwork.onerror = () => updateMedia({
      status: 'media', title: 'Midnight Drive', artist: '界面预览', source: 'SimPlay · 本地预览',
      track_key: 'preview-1', shuffle: false, repeat: 'off',
      controls: { prev: true, next: true, toggle_play: true, shuffle: true, repeat: true, seek: true },
      cover: window.simplayPreviewCover, position: 71, duration: 214, playing: true, volume: .6,
    });
    document.head.append(artwork);
  } else {
    let startInRelay = false;
    try {
      startInRelay = isDesktopHost && (
        new URLSearchParams(location.search).has('relay') ||
        localStorage.getItem('simplay_relay_autostart') === 'on'
      );
    } catch (_) {}
    if (startInRelay) {
      enterRelayMode({ silent: true, initial: true });
    } else {
      $('#engineStatus').textContent = '等待封面';
      view('home');
      render();
      connect();
    }
  }
})();
