/*
 * LocalKawarp — Zero-dependency offline WebGL fluid background engine
 * Implements the Kawase Blur + Domain Warping + Dithering + Dual-Texture Crossfade pipeline
 * inspired by better-lyrics/kawarp (MIT) and Justin Zhang's Diffuse technique.
 */
(function (global) {
  'use strict';

  const VERT_SRC = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const KAWASE_FRAG = `
    precision mediump float;
    varying vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec2 u_texelSize;
    uniform float u_offset;
    void main() {
      vec2 d = u_texelSize * (u_offset + 0.5);
      vec4 sum = texture2D(u_tex, clamp(v_uv + vec2(-d.x, -d.y), 0.002, 0.998));
      sum += texture2D(u_tex, clamp(v_uv + vec2( d.x, -d.y), 0.002, 0.998));
      sum += texture2D(u_tex, clamp(v_uv + vec2(-d.x,  d.y), 0.002, 0.998));
      sum += texture2D(u_tex, clamp(v_uv + vec2( d.x,  d.y), 0.002, 0.998));
      gl_FragColor = sum * 0.25;
    }
  `;

  const WARP_FRAG = `
    precision highp float;
    varying vec2 v_uv;
    uniform sampler2D u_currTex;
    uniform sampler2D u_prevTex;
    uniform float u_mix;
    uniform float u_time;
    uniform float u_warpIntensity;
    uniform float u_saturation;
    uniform vec3 u_tintColor;
    uniform float u_tintIntensity;
    uniform float u_dithering;
    uniform float u_scale;
    uniform vec2 u_resolution;

    // Smooth harmonic flow field for Apple Music / Diffuse-style domain warping
    vec2 flowField(vec2 p, float t) {
      float x = sin(p.y * 2.15 + t * 0.62) * 0.52
              + cos(p.x * 1.75 - t * 0.48 + 1.3) * 0.42
              + sin((p.x + p.y) * 1.45 + t * 0.37) * 0.30;
      float y = cos(p.x * 2.05 - t * 0.56 + 0.7) * 0.52
              + sin(p.y * 1.85 + t * 0.44 + 2.1) * 0.42
              + cos((p.x - p.y) * 1.35 - t * 0.33) * 0.30;
      return vec2(x, y);
    }

    // Interleaved gradient noise for banding-free dark gradients
    float ign(vec2 fragCoord) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(fragCoord, magic.xy)));
    }

    vec2 mirrorUV(vec2 uv) {
      vec2 m = mod(uv, 2.0);
      m = mix(m, 2.0 - m, step(1.0, m));
      return clamp(m, 0.015, 0.985);
    }

    void main() {
      vec2 aspect = vec2(u_resolution.x / max(1.0, u_resolution.y), 1.0);
      vec2 centered = (v_uv - 0.5) / max(0.05, u_scale);

      // Gentle global rotation so the color masses swirl organically
      float ang = u_time * 0.16;
      float ca = cos(ang), sa = sin(ang);
      vec2 p = mat2(ca, -sa, sa, ca) * (centered * aspect);

      // Two-stage domain warping (q -> r) for silky liquid streaks
      vec2 q = flowField(p * 1.15, u_time * 0.55);
      vec2 r = flowField(p * 1.45 + q * 0.85, u_time * 0.42 + 3.1);

      vec2 warpOffset = (q * 0.22 + r * 0.28) * u_warpIntensity;
      vec2 warpedUV = mirrorUV(v_uv + warpOffset);

      vec3 currCol = texture2D(u_currTex, warpedUV).rgb;
      vec3 prevCol = texture2D(u_prevTex, warpedUV).rgb;
      vec3 col = mix(prevCol, currCol, smoothstep(0.0, 1.0, u_mix));

      // Saturation boost (Apple Music vibrant glass look)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, u_saturation);
      col = pow(max(col, 0.0), vec3(0.78));

      // Subtle dark-area tint & gentle contrast shaping
      float darkMask = 1.0 - smoothstep(0.05, 0.65, luma);
      col = mix(col, u_tintColor, u_tintIntensity * (0.45 + 0.55 * darkMask));

      // Gentle vignette so foreground white typography always stays legible
      float dist = length((v_uv - 0.5) * vec2(1.15, 1.0));
      col *= (1.0 - smoothstep(0.35, 1.15, dist) * 0.28);

      // Dithering to kill 8-bit color banding
      float noise = (ign(gl_FragCoord.xy) - 0.5) * 2.0 * u_dithering;
      col = clamp(col + noise, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile failed: ' + err);
    }
    return sh;
  }

  function createProgram(gl, vSrc, fSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Program link failed: ' + err);
    }
    return prog;
  }

  function createTexture(gl, w, h, data) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
    return tex;
  }

  class LocalKawarp {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.opts = Object.assign({
        warpIntensity: 1.0,
        blurPasses: 8,
        animationSpeed: 1.0,
        transitionDuration: 1000,
        saturation: 1.5,
        tintColor: [0.16, 0.16, 0.24],
        tintIntensity: 0.15,
        dithering: 0.008,
        scale: 1.0,
        maxFps: 0,
        dprScale: 1.0
      }, options);

      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
      if (!gl) throw new Error('WebGL unavailable');
      this.gl = gl;

      this.blurSize = 256;
      this.kawaseProg = createProgram(gl, VERT_SRC, KAWASE_FRAG);
      this.warpProg = createProgram(gl, VERT_SRC, WARP_FRAG);
      this.kawaseLoc = {
        pos: gl.getAttribLocation(this.kawaseProg, 'a_pos'),
        texelSize: gl.getUniformLocation(this.kawaseProg, 'u_texelSize'),
        tex: gl.getUniformLocation(this.kawaseProg, 'u_tex'),
        offset: gl.getUniformLocation(this.kawaseProg, 'u_offset'),
      };
      this.warpLoc = {
        pos: gl.getAttribLocation(this.warpProg, 'a_pos'),
        currTex: gl.getUniformLocation(this.warpProg, 'u_currTex'),
        prevTex: gl.getUniformLocation(this.warpProg, 'u_prevTex'),
        mix: gl.getUniformLocation(this.warpProg, 'u_mix'),
        time: gl.getUniformLocation(this.warpProg, 'u_time'),
        warpIntensity: gl.getUniformLocation(this.warpProg, 'u_warpIntensity'),
        saturation: gl.getUniformLocation(this.warpProg, 'u_saturation'),
        tintColor: gl.getUniformLocation(this.warpProg, 'u_tintColor'),
        tintIntensity: gl.getUniformLocation(this.warpProg, 'u_tintIntensity'),
        dithering: gl.getUniformLocation(this.warpProg, 'u_dithering'),
        scale: gl.getUniformLocation(this.warpProg, 'u_scale'),
        resolution: gl.getUniformLocation(this.warpProg, 'u_resolution'),
      };

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      this.rawTex = createTexture(gl, 2, 2, new Uint8Array([10, 28, 52, 255, 0, 118, 192, 255, 14, 72, 138, 255, 8, 16, 30, 255]));
      this.pingTex = createTexture(gl, this.blurSize, this.blurSize, null);
      this.pongTex = createTexture(gl, this.blurSize, this.blurSize, null);
      this.currBlurredTex = createTexture(gl, this.blurSize, this.blurSize, null);
      this.prevBlurredTex = createTexture(gl, this.blurSize, this.blurSize, null);

      this.fbo = gl.createFramebuffer();

      this.running = false;
      this.rafId = null;
      this.time = 0;
      this.lastTs = null;
      this.lastDrawTs = 0;
      this.transitionStart = 0;
      this.mixValue = 1.0;
      this.hasLoadedOnce = false;

      this._blurRawInto(this.currBlurredTex);
      this._blurRawInto(this.prevBlurredTex);
      this.resize();
    }

    _bindQuad(loc) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    _blurRawInto(targetTex) {
      const gl = this.gl;
      const passes = Math.max(0, Math.min(20, Math.round(this.opts.blurPasses)));
      const size = this.blurSize;
      const loc = this.kawaseLoc;

      gl.useProgram(this.kawaseProg);
      this._bindQuad(loc.pos);
      gl.viewport(0, 0, size, size);
      gl.uniform2f(loc.texelSize, 1.0 / size, 1.0 / size);
      gl.uniform1i(loc.tex, 0);

      let readTex = this.rawTex;
      const totalSteps = Math.max(1, passes);
      for (let i = 0; i < totalSteps; i++) {
        const isLast = i === totalSteps - 1;
        const writeTex = isLast ? targetTex : (i % 2 === 0 ? this.pingTex : this.pongTex);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, writeTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readTex);
        gl.uniform1f(loc.offset, passes === 0 ? 0.0 : (i * 1.15 + 0.5));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        readTex = writeTex;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    setImage(image) {
      const gl = this.gl;
      [this.prevBlurredTex, this.currBlurredTex] = [this.currBlurredTex, this.prevBlurredTex];
      gl.bindTexture(gl.TEXTURE_2D, this.rawTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      this._blurRawInto(this.currBlurredTex);
      const now = performance.now();
      this.transitionStart = now;
      this.mixValue = this.hasLoadedOnce && this.opts.transitionDuration > 0 ? 0 : 1;
      this.hasLoadedOnce = true;
      this.renderFrame(now, 0);
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(2, (window.devicePixelRatio || 1) * this.opts.dprScale);
      const w = Math.max(2, Math.round((rect.width || window.innerWidth || 640) * dpr));
      const h = Math.max(2, Math.round((rect.height || window.innerHeight || 360) * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.renderFrame(performance.now(), 0);
    }

    renderFrame(now, dt) {
      const gl = this.gl;
      this.time += dt * this.opts.animationSpeed;
      if (this.mixValue < 1.0) {
        const dur = Math.max(50, this.opts.transitionDuration);
        this.mixValue = Math.min(1.0, (now - this.transitionStart) / dur);
      }

      const loc = this.warpLoc;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.warpProg);
      this._bindQuad(loc.pos);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.currBlurredTex);
      gl.uniform1i(loc.currTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.prevBlurredTex);
      gl.uniform1i(loc.prevTex, 1);

      gl.uniform1f(loc.mix, this.mixValue);
      gl.uniform1f(loc.time, this.time);
      gl.uniform1f(loc.warpIntensity, this.opts.warpIntensity);
      gl.uniform1f(loc.saturation, this.opts.saturation);
      gl.uniform3fv(loc.tintColor, this.opts.tintColor);
      gl.uniform1f(loc.tintIntensity, this.opts.tintIntensity);
      gl.uniform1f(loc.dithering, this.opts.dithering);
      gl.uniform1f(loc.scale, this.opts.scale);
      gl.uniform2f(loc.resolution, this.canvas.width, this.canvas.height);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.lastTs = null;
      const loop = (ts) => {
        if (!this.running) return;
        const minInterval = this.opts.maxFps > 0 ? (1000 / this.opts.maxFps) : 0;
        if (!minInterval || ts - this.lastDrawTs >= minInterval - 1) {
          const dt = this.lastTs === null ? 0.016 : Math.min(0.1, (ts - this.lastTs) / 1000);
          this.lastTs = ts;
          this.lastDrawTs = ts;
          this.renderFrame(ts, dt);
        }
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    dispose() {
      this.stop();
      const gl = this.gl;
      [this.rawTex, this.pingTex, this.pongTex, this.currBlurredTex, this.prevBlurredTex].forEach((t) => gl.deleteTexture(t));
      gl.deleteFramebuffer(this.fbo);
      gl.deleteBuffer(this.quadBuf);
      gl.deleteProgram(this.kawaseProg);
      gl.deleteProgram(this.warpProg);
    }
  }

  global.LocalKawarp = LocalKawarp;
})(window);
