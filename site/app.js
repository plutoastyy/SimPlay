(() => {
  const VIEWS = {
    dashboard: {
      src: "./media/dashboard.png",
      alt: "SimPlay 驾驶总览界面",
      label: "SimPlay · 驾驶总览",
      caption:
        "左侧显示车速、限速、油量与货运信息，右侧集成 3D 离线导航地图、蓝色 GPS 规划路线、红绿灯倒计时与底部迷你播放器。",
    },
    navigation: {
      src: "./media/map-navigation.png",
      alt: "SimPlay 全屏 3D 导航与红绿灯倒计时界面",
      label: "SimPlay · 3D 导航",
      caption:
        "柏林道路离线矢量底图搭配电光蓝 GPS 规划路线与目的地红针，顶部红绿灯倒计时 HUD 与左下驾驶速览一目了然。",
    },
    music: {
      src: "./media/music.png",
      alt: "SimPlay 桌面全屏音乐播放器与悬浮导航小窗",
      label: "SimPlay · 音乐悬浮窗",
      caption:
        "随封面色调动态变化的流光播放器，支持 Windows SMTC 播放控制、独立应用音量调节以及顶部悬浮转向与红绿灯倒计时条。",
    },
    setup: {
      src: "./media/setup-installer.png",
      alt: "SimPlay 运行环境检查与开源插件一键安装界面",
      label: "SimPlay · 一键安装器",
      caption:
        "启动自动识别 ETS2 / ATS 目录与游戏版本，一键安装、更新或卸载 MIT 开源遥测与红绿灯插件及离线矢量底图。",
    },
  };

  // Sticky header border
  const header = document.getElementById("site-header");
  const onScroll = () => {
    header.classList.toggle("is-scrolled", window.scrollY > 12);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // Scroll reveal
  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  // Hero stage segmented switcher with spring indicator
  const tablist = document.getElementById("stage-tabs");
  const indicator = document.getElementById("stage-indicator");
  const tabs = Array.from(tablist.querySelectorAll(".seg-tab"));
  const stageImage = document.getElementById("stage-image");
  const stageUrl = document.getElementById("stage-url");
  const stageCaption = document.getElementById("stage-caption");
  const stageExpand = document.getElementById("stage-expand-btn");

  const moveIndicator = (target) => {
    indicator.style.width = `${target.offsetWidth}px`;
    indicator.style.transform = `translateX(${target.offsetLeft - 5}px)`;
  };

  const selectView = (viewKey) => {
    const data = VIEWS[viewKey];
    if (!data) return;

    tabs.forEach((tab) => {
      const active = tab.dataset.view === viewKey;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      if (active) moveIndicator(tab);
    });

    stageImage.classList.add("is-switching");
    stageUrl.textContent = data.label;
    stageCaption.textContent = data.caption;

    const preload = new Image();
    preload.src = data.src;
    const swap = () => {
      stageImage.src = data.src;
      stageImage.alt = data.alt;
      stageImage.dataset.lightboxSrc = data.src;
      stageImage.dataset.lightboxCaption = data.caption;
      requestAnimationFrame(() => stageImage.classList.remove("is-switching"));
    };
    window.setTimeout(swap, 140);
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => selectView(tab.dataset.view));
  });

  const activeTab = tabs.find((t) => t.classList.contains("is-active")) || tabs[0];
  requestAnimationFrame(() => moveIndicator(activeTab));
  window.addEventListener("resize", () => {
    const current = tabs.find((t) => t.classList.contains("is-active"));
    if (current) moveIndicator(current);
  });

  // Preload hero view screenshots so tab switching feels instant
  Object.values(VIEWS).forEach((v) => {
    const img = new Image();
    img.src = v.src;
  });

  // Map theme preview toggle
  const mapCard = document.getElementById("map-preview-card");
  const mapThemeLabel = document.getElementById("map-theme-label");
  const themeChips = Array.from(document.querySelectorAll(".theme-chip"));
  const THEME_LABELS = {
    night: "当前预览：SimPlay 暗夜",
    midnight: "当前预览：午夜导航",
    day: "当前预览：日间浅色",
  };

  themeChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const theme = chip.dataset.mapTheme;
      mapCard.dataset.theme = theme;
      mapThemeLabel.textContent = THEME_LABELS[theme] || "";
      themeChips.forEach((c) => c.classList.toggle("is-active", c === chip));
    });
  });

  // Interactive floating traffic-light countdown capsule
  const hud = document.getElementById("hud-capsule");
  const hudCountdown = document.getElementById("hud-countdown");
  const hudSignalLabel = document.getElementById("hud-signal-label");
  const hudProgress = document.getElementById("hud-progress-bar");
  const hudDist = document.getElementById("hud-dist");

  const PHASES = [
    { signal: "red", seconds: 9, label: "前方 17 米", dist: 100, progress: 72 },
    { signal: "amber", seconds: 3, label: "准备起步", dist: 64, progress: 78 },
    { signal: "green", seconds: 12, label: "前方绿灯", dist: 24, progress: 86 },
  ];
  let phaseIndex = 0;
  let remaining = PHASES[0].seconds;

  const renderHud = () => {
    const p = PHASES[phaseIndex];
    hud.dataset.signal = p.signal;
    hudCountdown.textContent = `${remaining}s`;
    hudSignalLabel.textContent = p.label;
    hudDist.innerHTML = `${p.dist}<span>米</span>`;
    hudProgress.style.width = `${p.progress}%`;
  };

  hud.addEventListener("click", () => {
    phaseIndex = (phaseIndex + 1) % PHASES.length;
    remaining = PHASES[phaseIndex].seconds;
    renderHud();
  });

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!prefersReducedMotion) {
    window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        phaseIndex = (phaseIndex + 1) % PHASES.length;
        remaining = PHASES[phaseIndex].seconds;
      }
      renderHud();
    }, 1000);
  }

  // Copy demo command
  const copyBtn = document.getElementById("copy-demo-btn");
  copyBtn.addEventListener("click", async () => {
    const text = copyBtn.dataset.copy;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const prev = copyBtn.textContent;
    copyBtn.textContent = "已复制";
    window.setTimeout(() => {
      copyBtn.textContent = prev;
    }, 1600);
  });

  // Lightbox gallery
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxCaption = document.getElementById("lightbox-caption");
  const lightboxClose = document.getElementById("lightbox-close");
  const lightboxPrev = document.getElementById("lightbox-prev");
  const lightboxNext = document.getElementById("lightbox-next");

  const GALLERY = [
    { src: "./media/dashboard.png", caption: VIEWS.dashboard.caption },
    { src: "./media/map-navigation.png", caption: VIEWS.navigation.caption },
    { src: "./media/music.png", caption: VIEWS.music.caption },
    { src: "./media/setup-installer.png", caption: VIEWS.setup.caption },
    { src: "./media/mobile-landscape.png", caption: "手机横屏副屏：左侧紧凑导航栏，顶部车载悬浮转向与红绿灯倒计时卡片，下方流光播放器。" },
    { src: "./media/mobile-portrait.png", caption: "手机竖屏副屏：单手友好顶栏切换、悬浮红绿灯倒计时卡片、封面流光与独立音量滑杆。" },
  ];
  let galleryIdx = 0;

  const showLightbox = (src) => {
    const found = GALLERY.findIndex((item) => item.src === src);
    galleryIdx = found >= 0 ? found : 0;
    const item = GALLERY[galleryIdx];
    lightboxImg.src = item.src;
    lightboxImg.alt = item.caption;
    lightboxCaption.textContent = item.caption;
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
  };

  const closeLightbox = () => {
    lightbox.hidden = true;
    document.body.style.overflow = "";
  };

  const stepLightbox = (delta) => {
    galleryIdx = (galleryIdx + delta + GALLERY.length) % GALLERY.length;
    const item = GALLERY[galleryIdx];
    lightboxImg.src = item.src;
    lightboxImg.alt = item.caption;
    lightboxCaption.textContent = item.caption;
  };

  document.querySelectorAll("[data-lightbox-src]").forEach((img) => {
    img.addEventListener("click", () => showLightbox(img.dataset.lightboxSrc));
  });
  stageExpand.addEventListener("click", () => showLightbox(stageImage.dataset.lightboxSrc));
  lightboxClose.addEventListener("click", closeLightbox);
  lightboxPrev.addEventListener("click", () => stepLightbox(-1));
  lightboxNext.addEventListener("click", () => stepLightbox(1));
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  window.addEventListener("keydown", (e) => {
    if (lightbox.hidden) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") stepLightbox(-1);
    if (e.key === "ArrowRight") stepLightbox(1);
  });
})();
