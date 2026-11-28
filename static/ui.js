(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const preview = location.protocol === 'file:' || new URLSearchParams(location.search).has('preview');
  const frame = $('#frame');
  const statusSlot = $('.status-slot');
  const panels = { home: $('#mapView'), map: $('#mapView'), music: $('#musicView'),
    settings: $('#settingsView') };
  const connection = $('#connection');
  const seekBars = $$('.seek:not(.volume-control)');
  const volume = $('#appVolume');
  const volumeArea = volume.closest('.volume-row');
  const actionButtons = $$('[data-action]');
  const fluid = window.createCoverFluid($('.fluid'), (message) => { $('#engineStatus').textContent = message; });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let media = { status: 'starting' };
  let receivedAt = 0, dragging = null, dragPointer = null, activeCover = '';
  let socket = null, retry = null, toastTimer = null, shiftTimer = null, commandId = 0;
  let connected = false, address = '', currentView = '';
  let volumeDrag = null, volumePending = null, volumeQueued = null;
  let volumeInFlight = null, volumeTimer = null, lastVolumeSend = -Infinity;
  let coverFlight = null;
  const pending = new Map();
  const renderTelemetry = window.createTelemetryDisplay(frame);
  const gameMap = window.createGameMap();

  function icon(el, name) {
    if (el.dataset.renderedIcon === name) return;
    const paths = window.simplayIcons?.[name];
    if (!paths) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [attr, value] of Object.entries({
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(attr, value);
    for (const [tag, attrs] of paths) {
      const part = document.createElementNS(ns, tag);
      for (const [attr, value] of Object.entries(attrs)) if (attr !== 'key') part.setAttribute(attr, value);
      svg.append(part);
    }
    el.replaceChildren(svg);
    el.dataset.renderedIcon = name;
  }

  function notify(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2500);
  }

  function clock() {
    $('#clock').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }

  function view(name) {
    if (name === currentView) return;
    coverFlight?.cancel();
    const samePanel = currentView && panels[currentView] === panels[name];
    clearTimeout(shiftTimer);
    frame.classList.toggle('is-shifting', Boolean(samePanel));
    if (samePanel) shiftTimer = setTimeout(() => frame.classList.remove('is-shifting'), 380);
    currentView = name;
    frame.dataset.view = name;
    statusSlot.inert = name !== 'home';
    if (name !== 'home') statusSlot.setAttribute('aria-hidden', 'true');
    else statusSlot.removeAttribute('aria-hidden');
    for (const panel of new Set(Object.values(panels))) panel.hidden = panel !== panels[name];
    for (const button of $('.dock nav').children) {
      if (button.dataset.view === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    fluid.show(name === 'music');
    gameMap.show(name === 'home' || name === 'map');
  }

  function openMusicFromBar() {
    if (motion.matches || typeof frame.animate !== 'function') {
      view('music');
      return;
    }
    const cover = $('.mini-cover');
    const from = cover.getBoundingClientRect();
    const movingCover = document.createElement('div');
    movingCover.className = 'cover-flight';
    movingCover.setAttribute('aria-hidden', 'true');
    for (const child of cover.childNodes) movingCover.append(child.cloneNode(true));
    view('music');
    const destination = $('.full-cover');
    const to = destination.getBoundingClientRect();
    if (!from.width || !to.width) return;
    Object.assign(movingCover.style, {
      left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px',
    });
    document.body.append(movingCover);
    const enter = destination.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay: 350, duration: 210, easing: 'cubic-bezier(.25, .1, .25, 1)', fill: 'backwards',
    });
    const flight = movingCover.animate([
      { transform: 'translate(' + (from.left - to.left) + 'px, ' + (from.top - to.top) +
        'px) scale(' + from.width / to.width + ')', opacity: 1 },
      { opacity: 1, offset: .8 },
      { transform: 'none', opacity: 0 },
    ], { duration: 560, easing: 'cubic-bezier(.24, .68, .22, 1)' });
    coverFlight = flight;
    function settle() {
      movingCover.remove();
      enter.cancel();
      if (coverFlight === flight) coverFlight = null;
    }
    flight.finished.then(settle, settle);
    enter.finished.catch(() => {});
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

  async function loadVolumeRestore() {
    const api = window.pywebview?.api;
    if (!api?.get_volume_restore) return;
    const button = $('#volumeRestore');
    try {
      button.setAttribute('aria-checked', String(await api.get_volume_restore()));
      $('#volumeRestoreRow').hidden = false;
    } catch (_) {
      notify('无法读取退出时的音量设置');
    }
  }

  function setConnection(online) {
    connected = online;
    connection.dataset.status = online ? 'online' : 'offline';
    connection.title = online ? '本地服务已连接' : '本地服务未连接';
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

  function estimatedPosition() {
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
    volume.disabled = !available;
    volume.title = available ? media.source + ' 音量' : '未找到当前播放器的音频会话';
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
    const messages = { idle: '暂无播放', unavailable: 'Windows 媒体暂不可用', starting: '正在连接', offline: '服务已断开' };
    const title = live ? media.title : messages[media.status] || '暂无播放';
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
    repeat.title = ({ list: '列表循环', track: '单曲循环' })[media.repeat] || '循环关闭';
    repeat.setAttribute('aria-label', repeat.title);
    icon(repeat, media.repeat === 'track' ? 'Repeat1' : 'Repeat');
    for (const button of actionButtons) {
      const action = button.dataset.action;
      button.disabled = (!connected && !preview) || !media.controls?.[action];
      if (action === 'toggle_play') {
        button.title = media.playing ? '暂停' : '播放';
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
  }

  function updateMedia(next) {
    if (next.track_key !== media.track_key || !next.controls?.seek) {
      dragging = null;
      dragPointer = null;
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
      notify('播放器响应超时');
      renderProgress();
    }, 4500);
    pending.set(id, timer);
    socket.send(JSON.stringify({ type: 'cmd', id, action, value, track_key: media.track_key }));
    return id;
  }

  function setupSocket() {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let mediaRevision = -1;
    socket = new WebSocket(scheme + '//' + location.host + '/ws');
    socket.onopen = () => { setConnection(true); render(); };
    socket.onmessage = ({ data }) => {
      let payload;
      try { payload = JSON.parse(data); } catch (_) { return; }
      if (payload.type === 'state') {
        renderTelemetry(payload.telemetry);
        gameMap.update(payload.telemetry);
        if (payload.media_revision !== mediaRevision) {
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
        if (!payload.ok) notify('播放器未执行此操作');
      }
    };
    socket.onclose = () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      clearTimeout(volumeTimer);
      volumeTimer = volumeInFlight = volumeQueued = volumePending = null;
      setConnection(false);
      updateMedia({ status: 'offline' });
      renderTelemetry({ status: 'offline' });
      gameMap.update();
      retry = setTimeout(connect, 1400);
    };
  }

  async function connect() {
    clearTimeout(retry);
    try {
      const reply = await fetch('/api/info', { cache: 'no-store' });
      if (!reply.ok) throw new Error('Unavailable');
      const info = await reply.json();
      address = info.lan_url || '';
      $('#version').textContent = info.version;
      $('#lanRow').hidden = !address;
      $('#lanAddress').textContent = address;
      $('#mobileSetupLink').href = location.protocol === 'https:' ? info.setup_url || '/setup' : '/setup';
      setupSocket();
    } catch (_) {
      setConnection(false);
      updateMedia({ status: 'offline' });
      renderTelemetry({ status: 'offline' });
      gameMap.update();
      retry = setTimeout(connect, 1800);
    }
  }

  async function copyAddress() {
    if (!address) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(address);
      notify('已复制地址');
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
      notify(copied ? '已复制地址' : '未能复制副屏地址');
    }
  }

  for (const el of $$('[data-icon]')) icon(el, el.dataset.icon);
  for (const button of $('.dock nav').children) button.addEventListener('click', () => view(button.dataset.view));
  $('#musicSettings').addEventListener('click', () => view('settings'));
  $('#copyAddress').addEventListener('click', copyAddress);
  for (const entry of $$('.mini-cover, .mini-song')) entry.addEventListener('click', openMusicFromBar);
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
    bar.addEventListener('change', () => send('seek', Number(bar.value)));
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
  window.addEventListener('pywebviewready', loadVolumeRestore);
  loadVolumeRestore();
  clock();
  setInterval(clock, 1000);
  setInterval(() => {
    if (!document.hidden && (currentView === 'music' || currentView === 'home' || currentView === 'map')) renderProgress();
  }, 125);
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
    $('#engineStatus').textContent = '等待封面';
    view('home');
    render();
    connect();
  }
})();
