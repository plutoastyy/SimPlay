(() => {
  const status = document.querySelector('#mobileInstallStatus');
  const button = document.querySelector('#mobileInstall');
  if (location.protocol === 'file:' || new URLSearchParams(location.search).has('desktop')) return;

  const fullscreenMode = matchMedia('(display-mode: fullscreen)');
  const installed = fullscreenMode.matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const fullscreenRow = document.querySelector('#fullscreenRow');
  const fullscreenButton = document.querySelector('#fullscreenButton');
  const fullscreenStatus = document.querySelector('#fullscreenStatus');

  if (document.fullscreenEnabled && matchMedia('(any-pointer: coarse)').matches) {
    function syncFullscreen() {
      const entered = Boolean(document.fullscreenElement);
      fullscreenRow.hidden = fullscreenMode.matches && !entered;
      fullscreenButton.textContent = entered ? '退出全屏' : '进入全屏';
    }

    fullscreenButton.addEventListener('click', async () => {
      fullscreenStatus.hidden = true;
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (_) {
        fullscreenStatus.textContent = '浏览器未能切换全屏，请再试一次。';
        fullscreenStatus.hidden = false;
      }
      syncFullscreen();
    });
    document.addEventListener('fullscreenchange', syncFullscreen);
    fullscreenMode.addEventListener('change', syncFullscreen);
    syncFullscreen();
  }

  if (installed) return;

  function showStatus(message) {
    status.textContent = message;
    status.hidden = false;
  }

  let prompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    prompt = event;
    status.hidden = true;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    button.hidden = true;
  });
  button.addEventListener('click', async () => {
    const request = prompt;
    if (!request) return;
    prompt = null;
    button.hidden = true;
    try {
      await request.prompt();
    } catch (_) {
      showStatus('请从浏览器菜单添加到主屏幕。');
    }
  });

  if (location.protocol !== 'https:' || !window.isSecureContext) {
    showStatus('请先按说明信任证书，再通过 HTTPS 打开并安装。');
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/mobile-worker.js', { updateViaCache: 'none' }).catch(() => {
      showStatus('网页安装支持未能启用。请检查地址栏的证书状态后刷新。');
    });
  }
})();
