(async () => {
  const status = document.querySelector('#setupStatus');
  try {
    const response = await fetch('/api/info', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const info = await response.json();
    if (info.setup_url) {
      const setup = document.querySelector('#setupAddress');
      setup.href = setup.textContent = info.setup_url;
      if (window.renderSimplayQR?.(document.querySelector('#qrSetupBox'), info.setup_url)) {
        document.querySelector('#qrSetupCard').hidden = false;
        document.querySelector('#qrSection').hidden = false;
      }
    }
    if (info.certificate_sha256) {
      document.querySelector('#fingerprint').textContent = info.certificate_sha256.match(/.{2}/g).join(':');
      document.querySelector('#fingerprintDetails').hidden = false;
    }
    if (info.lan_url) {
      const https = document.querySelector('#httpsAddress');
      https.href = info.lan_url;
      https.hidden = false;
      status.textContent = info.lan_url;
      if (window.renderSimplayQR?.(document.querySelector('#qrLanBox'), info.lan_url)) {
        document.querySelector('#qrLanCard').hidden = false;
        document.querySelector('#qrSection').hidden = false;
      }
    } else {
      status.textContent = '找不到局域网地址。请确认这台电脑已连到局域网。';
    }
  } catch (_) {
    status.textContent = '无法读取 SimPlay 服务信息，请返回后重新打开此页。';
  }
})();
