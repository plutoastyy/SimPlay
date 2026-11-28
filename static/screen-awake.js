(() => {
  'use strict';
  const button = document.querySelector('#screenAwake');
  const status = document.querySelector('#awakeStatus');
  const shiftButton = document.querySelector('#pixelShift');
  const shiftStatus = document.querySelector('#pixelShiftStatus');
  const frame = document.querySelector('#frame');
  const offsets = [[2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0], [-2, -2], [0, -2], [2, -2]];
  const pointers = new Set();
  const nativeWindow = location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('desktop');
  let awakeWanted = true;
  let retryOnTouch = false;
  let mode = null;
  let browserLock = null;
  let pageEpoch = 0;
  let pageActive = true;
  let shiftEnabled = true;
  let shiftTimer = null;
  let offsetIndex = 0;

  try { shiftEnabled = localStorage.getItem('simplay_pixel_shift') !== 'off'; } catch (_) {}
  try { awakeWanted = localStorage.getItem('simplay_screen_awake') !== 'off'; } catch (_) {}

  function syncPixelShift() {
    const awake = mode === 'windows' || (browserLock && !browserLock.released);
    const active = shiftEnabled && awake && pageActive && !document.hidden;
    shiftButton.setAttribute('aria-checked', String(shiftEnabled));
    shiftStatus.textContent = active ? '运行中' : shiftEnabled ? '等待常亮' : '已关闭';
    if (active && shiftTimer === null) {
      shiftTimer = window.setInterval(() => {
        if (pointers.size || document.hidden) return;
        const [x, y] = offsets[offsetIndex];
        offsetIndex = (offsetIndex + 1) % offsets.length;
        frame.style.setProperty('--pixel-shift-x', x + 'px');
        frame.style.setProperty('--pixel-shift-y', y + 'px');
      }, 60_000);
    } else if (!active && shiftTimer !== null) {
      clearInterval(shiftTimer);
      shiftTimer = null;
      frame.style.removeProperty('--pixel-shift-x');
      frame.style.removeProperty('--pixel-shift-y');
    }
  }

  shiftButton.addEventListener('click', () => {
    shiftEnabled = !shiftEnabled;
    try { localStorage.setItem('simplay_pixel_shift', shiftEnabled ? 'on' : 'off'); } catch (_) {}
    syncPixelShift();
  });
  window.addEventListener('pointerdown', (event) => pointers.add(event.pointerId), true);
  window.addEventListener('pointerup', (event) => pointers.delete(event.pointerId), true);
  window.addEventListener('pointercancel', (event) => pointers.delete(event.pointerId), true);
  window.addEventListener('blur', () => pointers.clear());
  syncPixelShift();

  function show(message) {
    status.textContent = message;
    button.setAttribute('aria-checked', String(awakeWanted));
    syncPixelShift();
  }

  async function acquireBrowserLock() {
    const epoch = pageEpoch;
    const lock = await navigator.wakeLock.request('screen');
    if (epoch !== pageEpoch) {
      await lock.release();
      return;
    }
    browserLock = lock;
    mode = 'browser';
    lock.addEventListener('release', () => {
      if (browserLock !== lock) return;
      browserLock = null;
      mode = null;
      retryOnTouch = !document.hidden;
      show(document.hidden ? '返回此页面后恢复' : '系统已释放常亮，轻触页面重试');
    }, { once: true });
    if (lock.released) {
      browserLock = null;
      mode = null;
      show('系统已释放常亮，可重试');
      return;
    }
    show('浏览器常亮已开启');
  }

  async function enable() {
    const windows = window.pywebview?.api;
    if (typeof windows?.set_display_awake === 'function') {
      if (!await windows.set_display_awake(true)) throw new Error('Windows display request failed');
      mode = 'windows';
      show('Windows 常亮已开启');
      return;
    }
    if (nativeWindow) {
      show('等待桌面窗口就绪');
      return;
    }
    if (navigator.wakeLock) {
      await acquireBrowserLock();
      return;
    }
    show(isSecureContext ? '此浏览器不支持屏幕常亮' : '请通过局域网 HTTPS 地址开启');
  }

  async function disable() {
    if (mode === 'windows' && !await window.pywebview.api.set_display_awake(false)) {
      awakeWanted = true;
      show('Windows 未能关闭常亮，可重试');
      return;
    }
    mode = null;
    const lock = browserLock;
    browserLock = null;
    if (lock && !lock.released) await lock.release();
    show('已关闭');
  }

  async function requestAwake(allowTouchRetry = true) {
    if (!awakeWanted || mode || document.hidden || !pageActive || button.disabled) return;
    retryOnTouch = false;
    button.disabled = true;
    try {
      await enable();
    } catch (error) {
      retryOnTouch = allowTouchRetry && !nativeWindow && Boolean(navigator.wakeLock) &&
        (error.name === 'NotAllowedError' || error.name === 'SecurityError');
      show(retryOnTouch ? '轻触页面申请常亮' : '无法开启常亮，可重新打开开关');
    } finally {
      button.disabled = false;
    }
  }

  button.addEventListener('click', async () => {
    awakeWanted = !awakeWanted;
    retryOnTouch = false;
    if (awakeWanted) {
      show('正在申请常亮');
      await requestAwake();
    } else {
      button.disabled = true;
      try {
        await disable();
      } catch (_) {
        awakeWanted = Boolean(mode);
        show('无法关闭常亮，可重试');
      } finally {
        button.disabled = false;
      }
    }
    try { localStorage.setItem('simplay_screen_awake', awakeWanted ? 'on' : 'off'); } catch (_) {}
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pointers.clear();
    syncPixelShift();
    if (!document.hidden) void requestAwake();
  });
  document.addEventListener('click', (event) => {
    if (retryOnTouch && !button.contains(event.target)) void requestAwake(false);
  });
  window.addEventListener('pywebviewready', () => void requestAwake());

  window.addEventListener('pagehide', () => {
    pageEpoch += 1;
    pageActive = false;
    pointers.clear();
    syncPixelShift();
    // The native window clears its request on reload and close.
    if (mode === 'windows') return;
    mode = null;
    const lock = browserLock;
    browserLock = null;
    if (lock && !lock.released) lock.release().catch(() => {});
    show(awakeWanted ? '返回此页面后恢复' : '已关闭');
  });
  window.addEventListener('pageshow', (event) => {
    pageActive = true;
    syncPixelShift();
    if (event.persisted) void requestAwake();
  });
  show(awakeWanted ? '正在申请常亮' : '已关闭');
  void requestAwake();
})();
