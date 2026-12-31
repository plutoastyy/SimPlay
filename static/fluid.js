(() => {
  const modes = {
    best: { maxFps: 45, dprScale: 0.72, blurPasses: 8, animationSpeed: 1.08, transitionDuration: 700 },
    eco: { maxFps: 24, dprScale: 0.44, blurPasses: 6, animationSpeed: 0.88, transitionDuration: 560 },
    static: { maxFps: 0, dprScale: 0.62, blurPasses: 8, animationSpeed: 0, transitionDuration: 0 },
  };

  function defaultTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 256, 256);
    gradient.addColorStop(0, '#162c29');
    gradient.addColorStop(.38, '#387078');
    gradient.addColorStop(.69, '#a05853');
    gradient.addColorStop(1, '#1d2034');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
    return canvas;
  }

  class CanvasFluid {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.context = canvas.getContext('2d', { alpha: false });
      if (!this.context) throw new Error('Canvas 2D unavailable');
      this.options = options;
      this.time = 0;
      this.raf = null;
    }
    setImage(image) {
      const sample = document.createElement('canvas');
      sample.width = 18;
      sample.height = 18;
      const context = sample.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, 18, 18);
      this.texture = context.getImageData(0, 0, 18, 18).data;
      this.surface = this.context.createImageData(84, 54);
      this.resize();
    }
    resize() {
      this.canvas.width = 84;
      this.canvas.height = 54;
      if (this.texture) this.draw();
    }
    draw() {
      const { width, height, data } = this.surface;
      const t = this.time;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const u = x / width, v = y / height;
          const wave = Math.sin(v * 4.3 + u * 2.2 + t * .73);
          const s = Math.max(0, Math.min(16.99, 17 * (u + .23 * wave)));
          const r = Math.max(0, Math.min(16.99, 17 * (v + .25 * Math.cos(u * 4 - t * .54 + wave))));
          const a = Math.floor(s), b = Math.floor(r), tx = s - a, ty = r - b;
          const pixel = (a + b * 18) * 4, out = (x + y * width) * 4;
          for (let c = 0; c < 3; c++) {
            const upper = this.texture[pixel + c] * (1 - tx) + this.texture[pixel + c + 4] * tx;
            const lower = this.texture[pixel + c + 72] * (1 - tx) + this.texture[pixel + c + 76] * tx;
            data[out + c] = Math.pow((upper * (1 - ty) + lower * ty) / 255, .72) * 255;
          }
          data[out + 3] = 255;
        }
      }
      this.context.putImageData(this.surface, 0, 0);
    }
    start() {
      if (this.raf !== null || this.options.animationSpeed === 0) return;
      let last = performance.now();
      const fps = Math.min(27, this.options.maxFps);
      const frame = (now) => {
        if (now - last >= 1000 / fps - 1) {
          this.time += Math.min(.1, (now - last) / 1000) * this.options.animationSpeed;
          this.draw();
          last = now;
        }
        this.raf = requestAnimationFrame(frame);
      };
      this.raf = requestAnimationFrame(frame);
    }
    stop() {
      if (this.raf !== null) cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    dispose() { this.stop(); }
  }

  window.createCoverFluid = (host, onStatus) => {
    let canvas = host.querySelector('canvas');
    let engine = null, currentImage = null, currentSrc = '', visible = false;
    let neutral = null, hasMedia = false;
    let mode = 'best', preferCanvas = false, request = 0;
    let resizingPaused = false, resizeRaf = null;
    let lastW = 0, lastH = 0;

    function reset() {
      engine?.dispose();
      engine = null;
      lastW = 0;
      lastH = 0;
      const replacement = canvas.cloneNode(false);
      canvas.replaceWith(replacement);
      canvas = replacement;
    }

    function resizeIfNeeded() {
      if (!engine) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (w !== lastW || h !== lastH) {
        lastW = w;
        lastH = h;
        engine.resize();
      }
    }

    function sync() {
      if (!visible || document.hidden || !currentImage) {
        engine?.stop();
        return;
      }
      if (!engine) {
        if (!preferCanvas) {
          try {
            engine = new window.LocalKawarp(canvas, modes[mode]);
            const activeCanvas = canvas;
            canvas.addEventListener('webglcontextlost', (event) => {
              event.preventDefault();
              if (activeCanvas !== canvas) return;
              preferCanvas = true;
              reset();
              sync();
            });
          } catch (_) {
            preferCanvas = true;
            reset();
          }
        }
        if (!engine) {
          try { engine = new CanvasFluid(canvas, modes[mode]); }
          catch (_) { onStatus('静态底色'); return; }
        }
        onStatus(preferCanvas ? '兼容渲染' : 'WebGL 渲染');
        engine.setImage(currentImage);
      }
      canvas.hidden = false;
      resizeIfNeeded();
      if (mode !== 'static') engine.start();
    }

    const observer = new ResizeObserver(() => {
      if (resizingPaused || !visible || document.hidden || !currentImage || resizeRaf !== null) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        if (!resizingPaused && visible && !document.hidden && currentImage) resizeIfNeeded();
      });
    });
    observer.observe(host);
    document.addEventListener('visibilitychange', sync);
    canvas.hidden = true;

    function useTexture(texture) {
      currentImage = texture;
      if (engine) {
        engine.setImage(texture);
        onStatus(preferCanvas ? '兼容渲染' : 'WebGL 渲染');
      }
      sync();
    }

    function useDefaultTexture() {
      neutral ||= defaultTexture();
      useTexture(neutral);
    }

    return {
      show(nextVisible) { visible = nextVisible; sync(); },
      destroy() {
        visible = false;
        reset();
        canvas.hidden = true;
      },
      setTransitioning(active) {
        resizingPaused = Boolean(active);
        if (!resizingPaused && visible && !document.hidden && currentImage) {
          resizeIfNeeded();
        }
      },
      mode(nextMode) {
        if (mode === nextMode) return;
        mode = nextMode;
        reset();
        canvas.hidden = true;
        sync();
      },
      cover(src, live) {
        if (src === currentSrc && live === hasMedia) return;
        currentSrc = src;
        hasMedia = live;
        const id = ++request;
        if (live && !src) {
          useDefaultTexture();
          return;
        }
        if (!src) {
          currentImage = null;
          canvas.hidden = true;
          engine?.stop();
          onStatus('等待封面');
          return;
        }
        const cover = new Image();
        cover.onload = () => {
          if (id !== request) return;
          const texture = document.createElement('canvas');
          texture.width = 256;
          texture.height = 256;
          texture.getContext('2d').drawImage(cover, 0, 0, 256, 256);
          useTexture(texture);
        };
        cover.onerror = () => {
          if (id !== request) return;
          useDefaultTexture();
        };
        cover.src = src;
      },
    };
  };
})();
