/**
 * BloodFieldCanvas — zero-dependency renderer for Blood Wasm32 RGBA fields.
 *
 * Pulls pixels straight out of `vagus_render_field_rgba` in `vagus.wasm`
 * linear memory and presents them via WebGL2 (GLSL ES 3.00) with crisp
 * vignette + hover reticle + peak highlight lift, or falls back cleanly to
 * Canvas2D `putImageData` when WebGL2 is unavailable.
 */

const VERT_SRC = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_pointer;
uniform float u_pointer_active;
uniform float u_time;
out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 texUv = vec2(uv.x, 1.0 - uv.y);
  vec4 c = texture(u_tex, texUv);

  // Subtle peak specular lift on gold/teal maxima
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float bloom = smoothstep(0.55, 0.95, lum) * 0.08;
  vec3 col = c.rgb * (1.0 + bloom);

  // Soft edge vignette matching Linear-style obsidian frame
  vec2 centered = uv - 0.5;
  float vig = 1.0 - dot(centered, centered) * 0.55;
  col *= clamp(vig, 0.72, 1.0);

  // Subtle pointer reticle glow when actively hovering
  if (u_pointer_active > 0.01) {
    vec2 puv = vec2(u_pointer.x, 1.0 - u_pointer.y);
    float d = length((uv - puv) * vec2(u_res.x / max(1.0, u_res.y), 1.0));
    float ring = exp(-d * 10.0) * 0.09 * u_pointer_active;
    col += vec3(0.18, 0.77, 0.71) * ring;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export class BloodFieldCanvas {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} opts
   * @param {() => object} opts.getClient
   * @param {number} [opts.simWidth=320]
   * @param {number} [opts.simHeight=180]
   * @param {object} [opts.initialParams]
   * @param {(stats: {ms: number, backend: string, w: number, h: number}) => void} [opts.onStats]
   * @param {(params: object) => void} [opts.onParamsChange]
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.getClient = opts.getClient || (() => null);
    this.simW = opts.simWidth || 320;
    this.simH = opts.simHeight || 180;
    this.params = {
      mode: "mcpt_density",
      phase: 0.0,
      yaw: 0.68,
      pitch: 0.56,
      spot: 100.0,
      rate: 0.042,
      base_vol: 0.24,
      skew: -0.18,
      smile: 0.65,
      metric: "gamma",
      sharpe: 1.65,
      vol: 0.22,
      n_paths: 96,
      lat_us: 250.0,
      queue_power: 1.0,
      seed: 20260606,
      ...(opts.initialParams || {}),
    };
    this.onStats = opts.onStats || (() => {});
    this.onParamsChange = opts.onParamsChange || (() => {});

    this.reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    this.backend = "Canvas2D";
    this.gl = null;
    this.program = null;
    this.tex = null;
    this.ctx2d = null;
    this.offscreen = null;
    this.offCtx = null;
    this.imageData = null;

    this.inView = true;
    this.running = false;
    this.dirty = true;
    this.rafId = null;
    this.lastFrameTs = 0;
    this.lastRenderTs = 0;
    this.dragging = false;
    this.dragX = 0;
    this.dragY = 0;
    this.ptrX = 0.5;
    this.ptrY = 0.5;
    this.ptrActive = 0;

    this._initContext();
    this._bindInteractions();
    this._observeVisibility();
    this.resize();
  }

  _initContext() {
    let gl = null;
    try {
      gl = this.canvas.getContext("webgl2", {
        alpha: false,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      gl = null;
    }

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (vs && fs) {
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          this.gl = gl;
          this.program = prog;
          this.uRes = gl.getUniformLocation(prog, "u_res");
          this.uPtr = gl.getUniformLocation(prog, "u_pointer");
          this.uPtrAct = gl.getUniformLocation(prog, "u_pointer_active");
          this.uTime = gl.getUniformLocation(prog, "u_time");
          this.tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, this.tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            this.simW,
            this.simH,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            null
          );
          this.vao = gl.createVertexArray();
          this.backend = "WebGL2";
          return;
        }
        gl.deleteProgram(prog);
      }
    }

    // Fallback: Canvas2D scaled cleanly from offscreen RGBA ImageData buffer
    this.ctx2d = this.canvas.getContext("2d");
    this.offscreen = document.createElement("canvas");
    this.offscreen.width = this.simW;
    this.offscreen.height = this.simH;
    this.offCtx = this.offscreen.getContext("2d");
    this.imageData = this.offCtx.createImageData(this.simW, this.simH);
    this.backend = "Canvas2D";
  }

  _bindInteractions() {
    const c = this.canvas;
    const onMove = (e) => {
      const rect = c.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      this.ptrX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.ptrY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      this.ptrActive = 1.0;

      if (this.dragging) {
        const dx = e.clientX - this.dragX;
        const dy = e.clientY - this.dragY;
        this.dragX = e.clientX;
        this.dragY = e.clientY;
        if (this.params.mode === "vol_surface") {
          this.params.yaw += dx * 0.011;
          this.params.pitch = Math.max(0.22, Math.min(1.22, this.params.pitch + dy * 0.008));
        } else if (this.params.mode === "lob_heat") {
          this.params.lat_us = Math.max(0, Math.min(2000, this.params.lat_us + dx * 4.0));
          this.params.queue_power = Math.max(0, Math.min(3, this.params.queue_power - dy * 0.01));
          this.onParamsChange({ ...this.params });
        } else {
          this.params.phase += dx * 0.018;
          this.params.sharpe = Math.max(-0.2, Math.min(3.0, this.params.sharpe - dy * 0.008));
          this.onParamsChange({ ...this.params });
        }
        this.dirty = true;
        if (this.reducedMotion || !this.running) this.renderOnce();
      } else if (this.gl) {
        this.dirty = true;
      }
    };

    c.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.dragX = e.clientX;
      this.dragY = e.clientY;
      try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      c.style.cursor = "grabbing";
    });
    c.addEventListener("pointermove", onMove);
    const endDrag = () => {
      this.dragging = false;
      c.style.cursor = "grab";
    };
    c.addEventListener("pointerup", endDrag);
    c.addEventListener("pointercancel", endDrag);
    c.addEventListener("pointerleave", () => {
      this.ptrActive = 0;
      endDrag();
    });
    c.style.cursor = "grab";
  }

  _observeVisibility() {
    if (typeof IntersectionObserver === "undefined") return;
    this._io = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          this.inView = ent.isIntersecting;
        }
      },
      { threshold: 0.05 }
    );
    this._io.observe(this.canvas);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const w = Math.max(2, Math.round((rect.width || this.simW * 2) * dpr));
    const h = Math.max(2, Math.round((rect.height || this.simH * 2) * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = true;
    }
  }

  setParams(partial) {
    Object.assign(this.params, partial);
    this.dirty = true;
    this.renderOnce();
  }

  renderOnce(now = performance.now()) {
    const client = this.getClient();
    if (!client) return false;
    const res = client.renderFieldRgba(this.params, this.simW, this.simH);
    if (!res) return false;

    this.resize();
    if (this.gl && this.program) {
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        res.width,
        res.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        res.pixels
      );
      gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
      gl.uniform2f(this.uPtr, this.ptrX, this.ptrY);
      gl.uniform1f(this.uPtrAct, this.ptrActive);
      gl.uniform1f(this.uTime, now * 0.001);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (this.ctx2d && this.offCtx && this.imageData) {
      this.imageData.data.set(res.pixels);
      this.offCtx.putImageData(this.imageData, 0, 0);
      this.ctx2d.imageSmoothingEnabled = true;
      this.ctx2d.imageSmoothingQuality = "high";
      this.ctx2d.drawImage(this.offscreen, 0, 0, this.canvas.width, this.canvas.height);
    }

    this.dirty = false;
    this.lastRenderTs = now;
    this.onStats({ ms: res.ms, backend: this.backend, w: res.width, h: res.height });
    return true;
  }

  start() {
    this.renderOnce();
    if (this.reducedMotion || this.running) return;
    this.running = true;
    const tick = (now) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      if (!this.inView) return;
      // Gentle ~16 FPS Blood Wasm pixel updates so main thread stays effortless
      const dt = this.lastFrameTs ? Math.min(0.1, (now - this.lastFrameTs) * 0.001) : 0.016;
      this.lastFrameTs = now;
      if (!this.dragging) {
        this.params.phase += dt * 0.65;
        if (this.params.mode === "vol_surface") {
          this.params.yaw += dt * 0.08;
        }
      }
      if (this.dirty || now - this.lastRenderTs >= 62) {
        this.renderOnce(now);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
