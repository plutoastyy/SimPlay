(() => {
  'use strict';

  window.createSetupUI = ({ onMapsUpdated, notify } = {}) => {
    const alertBtn = document.querySelector('#setupAlertBtn');
    const alertText = document.querySelector('#setupAlertText');
    const alertIcon = alertBtn?.querySelector('.setup-pill-icon');
    const settingsNavBtn = document.querySelector('.dock nav button[data-view="settings"]');
    const settingsRow = document.querySelector('#setupSettingsRow');
    const settingsSummary = document.querySelector('#setupSettingsSummary');
    const openSettingsBtn = document.querySelector('#openSetupModal');

    const modal = document.querySelector('#setupModal');
    const closeBtn = document.querySelector('#setupClose');
    const noticeEl = document.querySelector('#setupNotice');
    const progressWrap = document.querySelector('#setupProgress');
    const progressLabel = document.querySelector('#setupProgressLabel');
    const progressPct = document.querySelector('#setupProgressPct');
    const progressFill = document.querySelector('#setupProgressFill');
    const versionHint = document.querySelector('#setupVersionHint');
    const gamesList = document.querySelector('#setupGamesList');
    const mapsList = document.querySelector('#setupMapsList');
    const recheckBtn = document.querySelector('#setupRecheck');
    const installAllBtn = document.querySelector('#setupInstallAll');
    const installAllText = document.querySelector('#setupInstallAllText');

    if (!alertBtn || !modal) {
      return { check: async () => {}, open: () => {} };
    }

    const isLocalDesktopHost = ['127.0.0.1', 'localhost'].includes(location.hostname);
    let state = null;
    let busy = false;
    let checking = false;
    let compactTimer = null;
    let progressTimer = null;
    let openManualPathGame = null;
    let noticeState = null; // { tone: 'success'|'error'|'info', text: string }

    function setIcon(el, name) {
      if (!el) return;
      el.dataset.icon = name;
      window.renderSimplayIcon?.(el, name);
    }

    function clearCompactTimer() {
      if (compactTimer) {
        clearTimeout(compactTimer);
        compactTimer = null;
      }
    }

    function stopProgressPoll() {
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
    }

    function renderNotice() {
      if (!noticeState || !noticeState.text) {
        noticeEl.hidden = true;
        noticeEl.textContent = '';
        delete noticeEl.dataset.tone;
        return;
      }
      noticeEl.hidden = false;
      noticeEl.dataset.tone = noticeState.tone || 'info';
      noticeEl.textContent = noticeState.text;
    }

    function setNotice(tone, text) {
      noticeState = text ? { tone, text } : null;
      renderNotice();
    }

    function renderProgress(task) {
      if (!task || !task.active) {
        progressWrap.hidden = true;
        return;
      }
      progressWrap.hidden = false;
      const pct = Math.max(0, Math.min(100, Math.round(Number(task.percent) || 0)));
      progressLabel.textContent = task.label || '正在安装…';
      progressPct.textContent = pct + '%';
      progressFill.style.width = pct + '%';
    }

    function renderAlertPill() {
      clearCompactTimer();
      if (!state || !state.desktop) {
        alertBtn.hidden = true;
        settingsNavBtn?.removeAttribute('data-badge');
        if (settingsRow) settingsRow.hidden = true;
        return;
      }

      if (settingsRow) settingsRow.hidden = false;
      alertBtn.hidden = false;
      alertBtn.classList.remove('is-compact');

      const missing = Number(state.missing_count) || 0;
      const anyGame = Boolean(state.any_game_found);

      if (busy) {
        alertBtn.dataset.state = 'checking';
        setIcon(alertIcon, 'Download');
        alertText.textContent = '正在安装缺失组件…';
        alertBtn.title = '正在安装组件，点击查看进度';
        settingsNavBtn?.setAttribute('data-badge', 'alert');
        if (settingsSummary) settingsSummary.textContent = '正在安装游戏插件或离线地图…';
        return;
      }

      if (missing > 0) {
        alertBtn.dataset.state = 'missing';
        setIcon(alertIcon, 'Download');
        alertText.textContent = `缺失 ${missing} 项组件 · 点击一键安装`;
        alertBtn.title = `检测到 ${missing} 项插件或离线地图未安装/需更新，点击一键安装`;
        settingsNavBtn?.setAttribute('data-badge', 'alert');
        if (settingsSummary) settingsSummary.textContent = `检测到 ${missing} 项插件或离线地图缺失/待更新，可一键自动安装`;
      } else if (!anyGame) {
        alertBtn.dataset.state = 'setup';
        setIcon(alertIcon, 'FolderOpen');
        alertText.textContent = '未检测到游戏目录 · 点击安装插件';
        alertBtn.title = '未自动检测到欧卡 2 / 美卡目录，点击手动定位并一键安装开源插件';
        settingsNavBtn?.setAttribute('data-badge', 'alert');
        if (settingsSummary) settingsSummary.textContent = '未自动检测到欧卡 2 / 美卡目录，点击指定目录后可一键安装插件';
      } else {
        alertBtn.dataset.state = 'ready';
        setIcon(alertIcon, 'PackageCheck');
        alertText.textContent = '运行环境已就绪';
        alertBtn.title = '插件与离线地图已就绪（点击查看或重新检查）';
        settingsNavBtn?.removeAttribute('data-badge');
        if (settingsSummary) settingsSummary.textContent = '游戏插件与离线地图均已就绪（点击可管理或重新检查）';
        if (modal.hidden) {
          compactTimer = setTimeout(() => {
            if (state?.desktop && !busy && modal.hidden && alertBtn.dataset.state === 'ready') {
              alertBtn.classList.add('is-compact');
            }
          }, 3000);
        }
      }
    }

    function createChip(text, tone) {
      const span = document.createElement('span');
      span.className = 'setup-chip';
      if (tone) span.dataset.tone = tone;
      span.textContent = text;
      return span;
    }

    function createMiniButton(label, variant, onClick, iconName) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'setup-action-btn' + (variant ? ' is-' + variant : '');
      btn.disabled = busy || checking;
      if (iconName) {
        const ic = document.createElement('span');
        ic.className = 'setup-btn-icon';
        ic.setAttribute('aria-hidden', 'true');
        setIcon(ic, iconName);
        btn.append(ic);
      }
      const txt = document.createElement('span');
      txt.textContent = label;
      btn.append(txt);
      btn.addEventListener('click', onClick);
      return btn;
    }

    function renderPluginRow(game, kind, title, filename, info) {
      const row = document.createElement('div');
      row.className = 'setup-item-row';

      const meta = document.createElement('div');
      meta.className = 'setup-item-meta';

      const head = document.createElement('div');
      head.className = 'setup-item-head';
      const strong = document.createElement('strong');
      strong.textContent = title;
      const code = document.createElement('code');
      code.textContent = filename;
      head.append(strong, code);

      const desc = document.createElement('p');
      desc.textContent = info?.detail || '';
      meta.append(head, desc);

      const controls = document.createElement('div');
      controls.className = 'setup-item-controls';

      const status = info?.status || 'no_game';
      if (status === 'installed') {
        const verTag = kind === 'signal' && info.installed_version && info.installed_version !== '已安装'
          ? `已安装 v${info.installed_version}` : '已安装';
        controls.append(createChip(verTag, 'ok'));
        const canUninstall = kind === 'signal' || info.installed_file === 'scs-telemetry.dll';
        if (game.found && canUninstall) {
          controls.append(createMiniButton('卸载', 'ghost', () => uninstallPlugin(game.id, kind)));
        }
      } else if (status === 'outdated') {
        controls.append(createChip(`需更新 v${info.target_version || ''}`, 'warn'));
        if (game.found && info.can_install) {
          controls.append(createMiniButton('更新', 'accent', () => runInstall([{ kind, target: game.id }])));
        }
      } else if (status === 'missing') {
        controls.append(createChip('未安装', 'missing'));
        if (game.found && info.can_install) {
          controls.append(createMiniButton('安装', 'accent', () => runInstall([{ kind, target: game.id }])));
        }
      } else if (status === 'unsupported_version') {
        controls.append(createChip('版本暂不匹配', 'muted'));
      } else {
        controls.append(createChip('待定位游戏', 'muted'));
      }

      row.append(meta, controls);
      return row;
    }

    function renderGames() {
      gamesList.replaceChildren();
      const games = state?.games || [];
      for (const game of games) {
        const card = document.createElement('article');
        card.className = 'setup-card';
        card.dataset.found = String(Boolean(game.found));

        const top = document.createElement('div');
        top.className = 'setup-card-top';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'setup-card-title';
        const h4 = document.createElement('h4');
        h4.textContent = game.name;
        titleWrap.append(h4);
        if (game.found) {
          titleWrap.append(createChip(game.version ? `v${game.version}` : '版本未知', game.version ? 'info' : 'muted'));
          if (game.running) titleWrap.append(createChip('运行中', 'warn'));
        } else {
          titleWrap.append(createChip('未检测到', 'muted'));
        }

        const dirBtn = createMiniButton(
          game.found ? '更改目录' : '选择目录',
          'subtle',
          () => selectGameFolder(game.id),
          'FolderOpen'
        );
        top.append(titleWrap, dirBtn);
        card.append(top);

        const pathLine = document.createElement('p');
        pathLine.className = 'setup-path';
        pathLine.textContent = game.found
          ? game.path
          : '未自动找到安装路径，点击右侧「选择目录」定位游戏根目录（如 Euro Truck Simulator 2）';
        if (game.found) pathLine.title = game.path;
        card.append(pathLine);

        if (openManualPathGame === game.id) {
          const form = document.createElement('form');
          form.className = 'setup-path-form';
          const input = document.createElement('input');
          input.type = 'text';
          input.placeholder = `输入${game.short}根目录路径，例如 D:\\SteamLibrary\\steamapps\\common\\...`;
          input.value = game.path || '';
          input.disabled = busy;
          const submit = document.createElement('button');
          submit.type = 'submit';
          submit.className = 'setup-action-btn is-accent';
          submit.textContent = '保存';
          submit.disabled = busy;
          form.append(input, submit);
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const val = input.value.trim();
            if (!val) return;
            await submitGamePath(game.id, val);
          });
          card.append(form);
        }

        const itemsBox = document.createElement('div');
        itemsBox.className = 'setup-item-list';
        itemsBox.append(
          renderPluginRow(game, 'telemetry', '基础遥测插件', 'scs-telemetry.dll · MIT', game.telemetry),
          renderPluginRow(game, 'signal', '红绿灯与道闸倒计时插件', 'ets2la_plugin.dll · MIT', game.signal),
        );
        card.append(itemsBox);
        gamesList.append(card);
      }
    }

    function renderMaps() {
      mapsList.replaceChildren();
      const maps = state?.maps || [];
      for (const m of maps) {
        const row = document.createElement('div');
        row.className = 'setup-map-row';

        const meta = document.createElement('div');
        meta.className = 'setup-item-meta';
        const head = document.createElement('div');
        head.className = 'setup-item-head';
        const strong = document.createElement('strong');
        strong.textContent = m.name;
        const size = document.createElement('span');
        size.className = 'setup-size';
        size.textContent = `约 ${m.size_mb} MB`;
        head.append(strong, size);
        if (m.recommended && !m.installed) head.append(createChip('推荐', 'warn'));
        meta.append(head);

        const controls = document.createElement('div');
        controls.className = 'setup-item-controls';
        if (m.installed) {
          controls.append(createChip('已安装', 'ok'));
        } else {
          controls.append(createChip('未安装', m.recommended ? 'missing' : 'muted'));
          controls.append(createMiniButton('下载', 'accent', () => runInstall([{ kind: 'map', target: m.id }]), 'Download'));
        }

        row.append(meta, controls);
        mapsList.append(row);
      }
    }

    function renderFooter() {
      const missing = Number(state?.missing_count) || 0;
      const anyGame = Boolean(state?.any_game_found);
      closeBtn.disabled = busy;
      recheckBtn.disabled = busy || checking;
      installAllBtn.disabled = busy || checking || missing === 0;
      if (busy) {
        installAllText.textContent = '正在安装中…';
      } else if (missing > 0) {
        installAllText.textContent = `一键安装全部缺失项（${missing}）`;
      } else if (!anyGame) {
        installAllText.textContent = '请先选择游戏目录';
      } else {
        installAllText.textContent = '全部必需项已就绪';
      }
    }

    function renderModal() {
      const supported = state?.supported_signal_versions || [];
      versionHint.textContent = supported.length
        ? `内置 MIT 开源插件 · 红绿灯支持 v${supported[0]}–v${supported[supported.length - 1]}`
        : '内置 MIT 开源插件';
      renderNotice();
      renderProgress(state?.task);
      renderGames();
      renderMaps();
      renderFooter();
    }

    async function check({ silent = false } = {}) {
      if (checking) return state;
      checking = true;
      if (!silent && isLocalDesktopHost && !state) {
        alertBtn.hidden = false;
        alertBtn.dataset.state = 'checking';
        alertBtn.classList.remove('is-compact');
        setIcon(alertIcon, 'RefreshCw');
        alertText.textContent = '正在检查运行环境…';
      }
      if (!modal.hidden) renderFooter();
      try {
        const res = await fetch('/api/setup/status', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        state = await res.json();
        checking = false;
        renderAlertPill();
        if (!modal.hidden) renderModal();
        return state;
      } catch (_) {
        if (!state) alertBtn.hidden = true;
        return null;
      } finally {
        if (checking) {
          checking = false;
          if (!modal.hidden) renderModal();
        }
      }
    }

    async function submitGamePath(game, path) {
      setNotice(null, '');
      try {
        const res = await fetch('/api/setup/game-path', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game, path }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNotice('error', data.detail || '目录校验失败，请确认选择的是游戏根目录。');
          return;
        }
        openManualPathGame = null;
        state = data;
        renderAlertPill();
        renderModal();
        setNotice('success', '已识别游戏目录，现在可以一键安装缺失的开源插件。');
        notify?.('已更新游戏目录');
      } catch (_) {
        setNotice('error', '保存游戏目录时连接失败，请重试。');
      }
    }

    async function selectGameFolder(game) {
      if (busy) return;
      const picker = window.pywebview?.api?.pick_game_folder;
      if (typeof picker === 'function') {
        try {
          const picked = await picker();
          if (picked) await submitGamePath(game, picked);
          return;
        } catch (_) {
          // Fall through to inline input when native dialog fails.
        }
      }
      openManualPathGame = openManualPathGame === game ? null : game;
      renderGames();
    }

    async function uninstallPlugin(game, kind) {
      if (busy) return;
      setNotice(null, '');
      busy = true;
      renderModal();
      try {
        const res = await fetch('/api/setup/uninstall', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game, kind }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNotice('error', data.detail || '卸载插件失败。');
          return;
        }
        state = data;
        setNotice('info', '插件已卸载。');
        notify?.('插件已卸载');
      } catch (_) {
        setNotice('error', '卸载插件时连接失败。');
      } finally {
        busy = false;
        renderAlertPill();
        renderModal();
      }
    }

    async function pollProgress() {
      try {
        const res = await fetch('/api/setup/progress', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.task) renderProgress(data.task);
      } catch (_) {}
    }

    async function runInstall(items, all = false) {
      if (busy) return;
      if (!all && (!items || !items.length)) return;
      setNotice(null, '');
      busy = true;
      renderAlertPill();
      renderModal();
      renderProgress({ active: true, label: '正在准备安装…', percent: 4 });
      stopProgressPoll();
      progressTimer = setInterval(pollProgress, 320);

      try {
        const res = await fetch('/api/setup/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(all ? { all: true } : { items }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNotice('error', data.detail || '安装请求失败，请重试。');
          return;
        }
        state = data;
        const task = data.task || {};
        if (task.error) {
          setNotice('error', task.error);
        } else if (task.installed_plugins && task.updated_maps) {
          setNotice(
            'success',
            task.needs_restart
              ? '开源插件与离线地图均已安装完成！检测到游戏正在运行，请重启欧卡/美卡并在弹出「高级 SDK 功能」提示时点击确定。'
              : '开源插件与离线地图均已安装完成！下次启动欧卡/美卡时，在弹出「高级 SDK 功能」提示点击确定即可生效。'
          );
          if (modal.hidden) notify?.('插件与地图安装完成');
        } else if (task.installed_plugins) {
          setNotice(
            'success',
            task.needs_restart
              ? '开源插件已安装！检测到游戏正在运行，请重启欧卡/美卡并在提示「检测到高级 SDK 功能」时点击确定生效。'
              : '开源插件已安装完成！启动欧卡/美卡并在提示「检测到高级 SDK 功能」时点击确定即可体验红绿灯倒计时与实时遥测。'
          );
          if (modal.hidden) notify?.('插件安装完成');
        } else if (task.updated_maps) {
          setNotice(
            'success',
            '离线矢量地图下载完成，已自动载入！'
          );
          if (modal.hidden) notify?.('离线地图已更新');
        }
        if (task.updated_maps) onMapsUpdated?.();
      } catch (_) {
        setNotice('error', '安装过程中与本地服务断开连接，请重试。');
      } finally {
        stopProgressPoll();
        busy = false;
        renderProgress({ active: false });
        renderAlertPill();
        renderModal();
      }
    }

    function open() {
      if (!state?.desktop) return;
      clearCompactTimer();
      modal.hidden = false;
      renderModal();
      check({ silent: true });
    }

    function close() {
      if (busy || modal.hidden) return;
      modal.hidden = true;
      openManualPathGame = null;
      renderAlertPill();
    }

    alertBtn.addEventListener('click', open);
    openSettingsBtn?.addEventListener('click', open);
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden && !busy) {
        event.preventDefault();
        close();
      }
    });
    recheckBtn.addEventListener('click', async () => {
      setNotice(null, '');
      const updated = await check({ silent: true });
      if (updated) {
        notify?.(updated.missing_count > 0
          ? `检测到 ${updated.missing_count} 项组件待安装`
          : updated.any_game_found ? '检查完成：环境已就绪' : '未检测到游戏目录');
      }
    });
    installAllBtn.addEventListener('click', () => runInstall(null, true));

    return { check, open, close };
  };
})();
