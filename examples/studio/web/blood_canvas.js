/**
 * BloodFieldCanvas — HD Retina WebGL2 + Vector renderer powered by Blood Wasm32.
 *
 * Fetches high-precision numerical scene data straight from `vagus.wasm`
 * (`vagus_scene_data_json`) and renders at full native devicePixelRatio (up to 2x):
 *   - vol_surface:  True 3D hardware-shaded 48×32 Black-Scholes mesh (Blinn–Phong,
 *                   Fresnel rim, floating floor grid, fwidth() AA grid & contours).
 *   - mcpt_density: Catmull–Rom bicubic HDR probability plume + fwidth() contours
 *                   + Retina vector sample paths, p10/p90 envelope & glowing Gold Path.
 *   - lob_heat:     Catmull–Rom bicubic L2 liquidity field + fwidth() wall ridges
 *                   + Retina Best Bid/Ask/Microprice + right-edge Volume Profile bars
 *                   + animated passive fill beacons.
 *
 * Falls back cleanly to native-DPR Canvas2D if WebGL2 is unavailable.
 */

// ── 3D Vol Surface Shaders (GLSL ES 3.00) ────────────────────────────────
const SURF_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_norm;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in float a_val;

uniform mat4 u_mvp;
uniform float u_time;

out vec3 v_pos;
out vec3 v_norm;
out vec2 v_uv;
out float v_val;

void main() {
  // Subtle living ripple at low amplitude so the surface feels alive without altering peak math
  float ripple = 0.008 * sin(u_time * 1.15 + a_uv.x * 6.28318 + a_uv.y * 4.0) * (0.25 + 0.75 * a_val);
  vec3 p = vec3(a_pos.x, a_pos.y, a_pos.z + ripple);
  v_pos = p;
  v_norm = a_norm;
  v_uv = a_uv;
  v_val = a_val;
  gl_Position = u_mvp * vec4(p, 1.0);
}`;

const SURF_FRAG = `#version 300 es
precision highp float;
in vec3 v_pos;
in vec3 v_norm;
in vec2 v_uv;
in float v_val;

uniform vec3 u_cam;
uniform vec2 u_pointer;
uniform float u_ptr_act;

out vec4 fragColor;

vec3 ramp(float t) {
  vec3 c0 = vec3(0.045, 0.075, 0.115);
  vec3 c1 = vec3(0.060, 0.255, 0.300);
  vec3 c2 = vec3(0.180, 0.768, 0.714);
  vec3 c3 = vec3(0.955, 0.775, 0.315);
  if (t < 0.32) return mix(c0, c1, t / 0.32);
  if (t < 0.74) return mix(c1, c2, (t - 0.32) / 0.42);
  return mix(c2, c3, (t - 0.74) / 0.26);
}

void main() {
  vec3 N = normalize(v_norm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(u_cam - v_pos);
  vec3 L1 = normalize(vec3(0.58, -0.45, 0.85));
  vec3 L2 = normalize(vec3(-0.75, 0.55, 0.45));
  vec3 H1 = normalize(L1 + V);

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(N, H1), 0.0), 42.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  vec3 base = ramp(clamp(v_val, 0.0, 1.0));
  vec3 col = base * (0.44 + 0.62 * diff1 + 0.22 * diff2)
           + vec3(0.88, 0.96, 0.98) * spec * 0.34
           + vec3(0.18, 0.77, 0.72) * fres * 0.36;

  // Screen-space AA wireframe grid via fwidth()
  vec2 guv = v_uv * vec2(24.0, 16.0);
  vec2 gdist = abs(fract(guv - 0.5) - 0.5) / max(fwidth(guv), vec2(1e-4));
  float gline = 1.0 - min(min(gdist.x, gdist.y), 1.0);

  vec2 muv = v_uv * vec2(6.0, 4.0);
  vec2 mdist = abs(fract(muv - 0.5) - 0.5) / max(fwidth(muv), vec2(1e-4));
  float mline = 1.0 - min(min(mdist.x, mdist.y), 1.0);

  // Screen-space AA topographic contour rings every 0.10 elevation
  float cv = v_val * 10.0;
  float cdist = abs(fract(cv - 0.5) - 0.5) / max(fwidth(cv), 1e-4);
  float cline = 1.0 - min(cdist, 1.0);

  vec3 gridCol = mix(base, vec3(0.88, 0.95, 0.98), 0.45);
  col = mix(col, gridCol, gline * 0.22);
  col = mix(col, vec3(0.82, 0.93, 0.95), mline * 0.24);
  col = mix(col, mix(vec3(0.28, 0.92, 0.85), vec3(1.0, 0.88, 0.52), v_val), cline * 0.32);

  // Soft distance edge polish
  col *= 0.92 + 0.08 * smoothstep(-0.8, 0.6, v_pos.z);

  fragColor = vec4(clamp(col, 0.0, 1.0), 0.96);
}`;

const FLOOR_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec2 a_uv;
uniform mat4 u_mvp;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

const FLOOR_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  vec2 uv = v_uv * vec2(12.0, 8.0);
  vec2 g = abs(fract(uv - 0.5) - 0.5) / max(fwidth(uv), vec2(1e-4));
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  vec2 c = v_uv - 0.5;
  float fade = 1.0 - smoothstep(0.25, 0.68, length(c));
  vec3 col = vec3(0.11, 0.20, 0.26) * line;
  float alpha = line * fade * 0.45;
  fragColor = vec4(col, alpha);
}`;

// ── Fullscreen Bicubic Field Shaders (MCPT Density & L2 Liquidity) ───────
const FULL_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const MCPT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_tex_size;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_ptr_act;
out vec4 fragColor;

// Smooth 4-tap cubic B-spline reconstruction (zero blockiness at any DPR)
vec4 sampleSmooth(vec2 uv) {
  vec2 coord = uv * u_tex_size - 0.5;
  vec2 f = fract(coord);
  vec2 i = floor(coord);
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / u_tex_size;
  vec2 h1 = (i + 1.5 + w3 / g1) / u_tex_size;
  vec4 t00 = texture(u_tex, vec2(h0.x, h0.y));
  vec4 t10 = texture(u_tex, vec2(h1.x, h0.y));
  vec4 t01 = texture(u_tex, vec2(h0.x, h1.y));
  vec4 t11 = texture(u_tex, vec2(h1.x, h1.y));
  return mix(mix(t11, t10, g0.y), mix(t01, t00, g0.y), g0.x);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec3 bg = mix(vec3(0.025, 0.036, 0.055), vec3(0.036, 0.054, 0.078), uv.y);

  // Inner plot bounds matching HiDPI overlay padding
  vec2 pad = vec2(0.035, 0.08);
  vec2 puv = (uv - pad) / (1.0 - pad * 2.0);
  if (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0) {
    fragColor = vec4(bg, 1.0);
    return;
  }

  float d = sampleSmooth(vec2(puv.x, puv.y)).r;
  float shimmer = 0.94 + 0.06 * sin(u_time * 1.4 - puv.x * 5.0);
  float glow = smoothstep(0.04, 1.0, d) * shimmer;

  vec3 cLow = vec3(0.035, 0.145, 0.175);
  vec3 cMid = vec3(0.105, 0.500, 0.490);
  vec3 cHi  = vec3(0.220, 0.855, 0.785);
  vec3 plume = glow < 0.55 ? mix(cLow, cMid, glow / 0.55) : mix(cMid, cHi, (glow - 0.55) / 0.45);
  vec3 col = mix(bg, plume, clamp(glow * 0.82, 0.0, 0.92));

  // Razor-sharp 1px topographic density contours via fwidth()
  float lv = d * 7.0;
  float cdist = abs(fract(lv - 0.5) - 0.5) / max(fwidth(lv), 1e-4);
  float iso = (1.0 - min(cdist, 1.0)) * smoothstep(0.16, 0.45, d);
  col += vec3(0.26, 0.92, 0.86) * iso * 0.24;

  // Soft hover illumination
  if (u_ptr_act > 0.01) {
    vec2 pv = vec2(u_pointer.x, 1.0 - u_pointer.y);
    float pd = length((uv - pv) * vec2(u_res.x / max(1.0, u_res.y), 1.0));
    col += vec3(0.18, 0.77, 0.71) * exp(-pd * 12.0) * 0.08 * u_ptr_act;
  }

  // Vignette
  vec2 vc = uv - 0.5;
  col *= clamp(1.0 - dot(vc, vc) * 0.36, 0.78, 1.0);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const LOB_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_tex_size;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_ptr_act;
out vec4 fragColor;

vec2 sampleSmooth(vec2 uv) {
  vec2 coord = uv * u_tex_size - 0.5;
  vec2 f = fract(coord);
  vec2 i = floor(coord);
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / u_tex_size;
  vec2 h1 = (i + 1.5 + w3 / g1) / u_tex_size;
  vec2 t00 = texture(u_tex, vec2(h0.x, h0.y)).rg;
  vec2 t10 = texture(u_tex, vec2(h1.x, h0.y)).rg;
  vec2 t01 = texture(u_tex, vec2(h0.x, h1.y)).rg;
  vec2 t11 = texture(u_tex, vec2(h1.x, h1.y)).rg;
  return mix(mix(t11, t10, g0.y), mix(t01, t00, g0.y), g0.x);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec3 bg = mix(vec3(0.025, 0.036, 0.052), vec3(0.034, 0.048, 0.068), uv.y);

  vec2 d = sampleSmooth(uv);
  float bid = d.r;
  float ask = d.g;
  float pulse = 0.94 + 0.06 * sin(u_time * 1.8 - uv.x * 6.0);

  vec3 bidCol = mix(vec3(0.04, 0.22, 0.26), vec3(0.18, 0.84, 0.77), clamp(bid * 1.15, 0.0, 1.0));
  vec3 askCol = mix(vec3(0.24, 0.06, 0.08), vec3(0.94, 0.36, 0.36), clamp(ask * 1.15, 0.0, 1.0));

  vec3 col = bg;
  col = mix(col, bidCol * pulse, clamp(bid * 0.92, 0.0, 0.95));
  col = mix(col, askCol * pulse, clamp(ask * 0.92, 0.0, 0.95));

  // Crisp liquidity-wall contour ridges via fwidth()
  float bLv = bid * 5.0;
  float bIso = (1.0 - min(abs(fract(bLv - 0.5) - 0.5) / max(fwidth(bLv), 1e-4), 1.0)) * smoothstep(0.18, 0.55, bid);
  float aLv = ask * 5.0;
  float aIso = (1.0 - min(abs(fract(aLv - 0.5) - 0.5) / max(fwidth(aLv), 1e-4), 1.0)) * smoothstep(0.18, 0.55, ask);
  col += vec3(0.28, 0.96, 0.89) * bIso * 0.26;
  col += vec3(1.00, 0.52, 0.50) * aIso * 0.24;

  // Vignette
  vec2 vc = uv - 0.5;
  col *= clamp(1.0 - dot(vc, vc) * 0.34, 0.80, 1.0);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("Shader compile failed:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function link(gl, vsSrc, fsSrc) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.warn("Program link failed:", gl.getProgramInfoLog(p));
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

// ── Minimal 4×4 matrix math (perspective * lookAt) ───────────────────────
function mat4Mul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const o = new Float32Array(16);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) * nf;
  o[11] = -1;
  o[14] = 2 * far * near * nf;
  return o;
}

function mat4LookAt(eye, target, up) {
  const zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  const zl = Math.hypot(zx, zy, zz) || 1;
  const fz = [zx / zl, zy / zl, zz / zl];
  const sx = up[1] * fz[2] - up[2] * fz[1];
  const sy = up[2] * fz[0] - up[0] * fz[2];
  const sz = up[0] * fz[1] - up[1] * fz[0];
  const sl = Math.hypot(sx, sy, sz) || 1;
  const fx = [sx / sl, sy / sl, sz / sl];
  const fy = [
    fz[1] * fx[2] - fz[2] * fx[1],
    fz[2] * fx[0] - fz[0] * fx[2],
    fz[0] * fx[1] - fz[1] * fx[0],
  ];
  const o = new Float32Array(16);
  o[0] = fx[0]; o[4] = fx[1]; o[8] = fx[2];
  o[1] = fy[0]; o[5] = fy[1]; o[9] = fy[2];
  o[2] = fz[0]; o[6] = fz[1]; o[10] = fz[2];
  o[12] = -(fx[0] * eye[0] + fx[1] * eye[1] + fx[2] * eye[2]);
  o[13] = -(fy[0] * eye[0] + fy[1] * eye[1] + fy[2] * eye[2]);
  o[14] = -(fz[0] * eye[0] + fz[1] * eye[1] + fz[2] * eye[2]);
  o[15] = 1;
  return o;
}

export class BloodFieldCanvas {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.getClient = opts.getClient || (() => null);
    this.params = {
      mode: "mcpt_density",
      phase: 0.0,
      yaw: 0.78,
      pitch: 0.56,
      spot: 100.0,
      rate: 0.0425,
      base_vol: 0.24,
      skew: -0.18,
      smile: 0.65,
      metric: "gamma",
      sharpe: 1.65,
      vol: 0.22,
      n_paths: 140,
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
    this.overlay = null;
    this.octx = null;
    this.sceneData = null;
    this.sceneKey = "";
    this.externalSceneMode = false;
    this.cssW = 640;
    this.cssH = 360;
    this.dpr = 1;

    this.inView = true;
    this.running = false;
    this.rafId = null;
    this.lastTs = 0;
    this.velYaw = 0;
    this.dragging = false;
    this.dragX = 0;
    this.dragY = 0;
    this.ptrX = 0.5;
    this.ptrY = 0.5;
    this.ptrActive = 0;

    this._initOverlay();
    this._initGl();
    this._bindInteractions();
    this._observeVisibility();
    this.resize();
  }

  _initOverlay() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    if (getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }
    const ov = document.createElement("canvas");
    ov.setAttribute("aria-hidden", "true");
    ov.style.position = "absolute";
    ov.style.inset = "0";
    ov.style.width = "100%";
    ov.style.height = "100%";
    ov.style.pointerEvents = "none";
    ov.style.display = "block";
    parent.insertBefore(ov, this.canvas.nextSibling);
    this.overlay = ov;
    this.octx = ov.getContext("2d");
  }

  _initGl() {
    let gl = null;
    try {
      gl = this.canvas.getContext("webgl2", {
        alpha: false,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      gl = null;
    }
    if (!gl) {
      this.backend = "Canvas2D";
      return;
    }

    const surfProg = link(gl, SURF_VERT, SURF_FRAG);
    const floorProg = link(gl, FLOOR_VERT, FLOOR_FRAG);
    const mcptProg = link(gl, FULL_VERT, MCPT_FRAG);
    const lobProg = link(gl, FULL_VERT, LOB_FRAG);
    if (!surfProg || !floorProg || !mcptProg || !lobProg) {
      this.backend = "Canvas2D";
      return;
    }

    this.gl = gl;
    this.surfProg = surfProg;
    this.floorProg = floorProg;
    this.mcptProg = mcptProg;
    this.lobProg = lobProg;

    this.fullVao = gl.createVertexArray();
    this.surfVao = gl.createVertexArray();
    this.surfVbo = gl.createBuffer();
    this.surfIbo = gl.createBuffer();
    this.surfIndexCount = 0;

    // 3D Floor quad
    this.floorVao = gl.createVertexArray();
    this.floorVbo = gl.createBuffer();
    gl.bindVertexArray(this.floorVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorVbo);
    const fy = -0.18;
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1.15, -1.0, fy, 0, 0,
         1.15, -1.0, fy, 1, 0,
         1.15,  1.0, fy, 1, 1,
        -1.15, -1.0, fy, 0, 0,
         1.15,  1.0, fy, 1, 1,
        -1.15,  1.0, fy, 0, 1,
      ]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);

    this.mcptTex = gl.createTexture();
    this.lobTex = gl.createTexture();
    this.backend = "WebGL2";
  }

  _bindInteractions() {
    const c = this.canvas;
    const onMove = (e) => {
      const rect = c.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      this.ptrX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.ptrY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      this.ptrActive = 1.0;

      if (this.dragging && this.params.mode === "vol_surface") {
        const dx = e.clientX - this.dragX;
        const dy = e.clientY - this.dragY;
        this.dragX = e.clientX;
        this.dragY = e.clientY;
        this.params.yaw += dx * 0.01;
        this.velYaw = dx * 0.004;
        this.params.pitch = Math.max(0.24, Math.min(1.18, this.params.pitch + dy * 0.0075));
        this._draw(performance.now());
      }
    };
    c.addEventListener("pointerdown", (e) => {
      if (this.params.mode !== "vol_surface") return;
      this.dragging = true;
      this.velYaw = 0;
      this.dragX = e.clientX;
      this.dragY = e.clientY;
      try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      c.style.cursor = "grabbing";
    });
    c.addEventListener("pointermove", onMove);
    const end = () => {
      this.dragging = false;
      c.style.cursor = this.params.mode === "vol_surface" ? "grab" : "default";
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerleave", () => {
      this.ptrActive = 0;
      end();
    });
    c.style.cursor = this.params.mode === "vol_surface" ? "grab" : "default";
  }

  _observeVisibility() {
    if (typeof IntersectionObserver === "undefined") return;
    this._io = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) this.inView = ent.isIntersecting;
      },
      { threshold: 0.05 }
    );
    this._io.observe(this.canvas);
    if (typeof ResizeObserver !== "undefined") {
      this._ro = new ResizeObserver(() => {
        this.resize();
        this._draw(performance.now());
      });
      this._ro.observe(this.canvas);
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || 640));
    const cssH = Math.max(80, Math.round(rect.height || 360));
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const pw = Math.round(cssW * dpr);
    const ph = Math.round(cssH * dpr);
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.overlay && (this.overlay.width !== pw || this.overlay.height !== ph)) {
      this.overlay.width = pw;
      this.overlay.height = ph;
    }
  }

  _dataKey() {
    const p = this.params;
    if (p.mode === "vol_surface") {
      return `vs|${p.metric}|${p.spot.toFixed(1)}|${p.rate.toFixed(3)}|${p.base_vol.toFixed(3)}|${p.skew.toFixed(3)}|${p.smile.toFixed(2)}`;
    }
    if (p.mode === "lob_heat") {
      return `lob|${Math.round(p.lat_us)}|${p.queue_power.toFixed(2)}|${p.seed}`;
    }
    return `mc|${p.sharpe.toFixed(2)}|${p.vol.toFixed(2)}|${p.n_paths}|${p.seed}`;
  }

  _refreshScene(force = false) {
    if (this.externalSceneMode && !force) return Boolean(this.sceneData);
    const client = this.getClient();
    if (!client) return false;
    const key = this._dataKey();
    if (!force && this.sceneData && this.sceneKey === key) return true;
    const data = client.getSceneData(this.params);
    if (!data) return false;
    this.sceneData = data;
    this.sceneKey = key;
    if (this.gl) this._uploadSceneToGl(data);
    return true;
  }

  /**
   * Inject real engine-computed scene data (from `vagus_mcpt_curves_json` or
   * `vagus_lob_replay_json`) directly into the WebGL2 + Retina vector renderer.
   */
  setSceneData(data) {
    if (!data) return;
    this.externalSceneMode = true;
    this.params.mode = data.mode;
    this.sceneData = data;
    this.sceneKey = `ext|${data.mode}|${Date.now()}`;
    this.canvas.style.cursor = data.mode === "vol_surface" ? "grab" : "default";
    if (this.gl) this._uploadSceneToGl(data);
    this._draw(performance.now());
  }

  _uploadSceneToGl(data) {
    const gl = this.gl;
    if (data.mode === "vol_surface") {
      const nx = data.nx, ny = data.ny, z = data.z;
      const verts = new Float32Array(nx * ny * 9);
      const scaleZ = 0.88;
      const xSpan = 1.95;
      const ySpan = 1.65;
      const zAt = (i, j) => z[j * nx + i];
      const normAt = (i, j) => {
        const xm = Math.max(0, i - 1), xp = Math.min(nx - 1, i + 1);
        const ym = Math.max(0, j - 1), yp = Math.min(ny - 1, j + 1);
        const dx = ((xp - xm) / (nx - 1)) * xSpan;
        const dy = ((yp - ym) / (ny - 1)) * ySpan;
        const dzdx = ((zAt(xp, j) - zAt(xm, j)) * scaleZ) / Math.max(1e-5, dx);
        const dzdy = ((zAt(i, yp) - zAt(i, ym)) * scaleZ) / Math.max(1e-5, dy);
        const len = Math.hypot(-dzdx, -dzdy, 1.0) || 1;
        return [-dzdx / len, -dzdy / len, 1.0 / len];
      };
      for (let j = 0; j < ny; j += 1) {
        const v = j / (ny - 1);
        const py = (v - 0.5) * ySpan;
        for (let i = 0; i < nx; i += 1) {
          const u = i / (nx - 1);
          const px = (u - 0.5) * xSpan;
          const val = z[j * nx + i];
          const pz = val * scaleZ;
          const [nxv, nyv, nzv] = normAt(i, j);
          const o = (j * nx + i) * 9;
          verts[o] = px; verts[o + 1] = py; verts[o + 2] = pz;
          verts[o + 3] = nxv; verts[o + 4] = nyv; verts[o + 5] = nzv;
          verts[o + 6] = u; verts[o + 7] = v; verts[o + 8] = val;
        }
      }
      const indices = new Uint16Array((nx - 1) * (ny - 1) * 6);
      let idx = 0;
      for (let j = 0; j < ny - 1; j += 1) {
        for (let i = 0; i < nx - 1; i += 1) {
          const k00 = j * nx + i;
          const k10 = k00 + 1;
          const k01 = k00 + nx;
          const k11 = k01 + 1;
          indices[idx++] = k00; indices[idx++] = k10; indices[idx++] = k11;
          indices[idx++] = k00; indices[idx++] = k11; indices[idx++] = k01;
        }
      }
      gl.bindVertexArray(this.surfVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.surfVbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 32);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.surfIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      this.surfIndexCount = indices.length;
      gl.bindVertexArray(null);
    } else if (data.mode === "mcpt_density") {
      const nx = data.nx, ny = data.ny;
      const rgba = new Uint8Array(nx * ny * 4);
      for (let i = 0; i < nx * ny; i += 1) {
        const v = Math.max(0, Math.min(255, data.dens[i] | 0));
        rgba[i * 4] = v;
        rgba[i * 4 + 3] = 255;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.mcptTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nx, ny, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    } else if (data.mode === "lob_heat") {
      const nx = data.nx, ny = data.ny;
      const rgba = new Uint8Array(nx * ny * 4);
      for (let i = 0; i < nx * ny; i += 1) {
        const q = data.grid[i] | 0;
        if (q > 0) rgba[i * 4] = Math.min(255, q * 2);
        else if (q < 0) rgba[i * 4 + 1] = Math.min(255, -q * 2);
        rgba[i * 4 + 3] = 255;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.lobTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nx, ny, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    }
  }

  _drawOverlayMcpt(data, now) {
    const ctx = this.octx;
    if (!ctx) return;
    const W = this.cssW, H = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const padX = W * 0.035;
    const padY = H * 0.08;
    const pw = W - padX * 2;
    const ph = H - padY * 2;
    const n = data.gold.length;
    const xAt = (i) => padX + (i / (n - 1)) * pw;
    const yAt = (v) => padY + (1 - v) * ph;

    // Subtle crisp coordinate grid
    ctx.strokeStyle = "rgba(120, 148, 174, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k <= 6; k += 1) {
      const gx = Math.round(padX + (k / 6) * pw) + 0.5;
      ctx.moveTo(gx, padY); ctx.lineTo(gx, padY + ph);
    }
    for (let k = 0; k <= 4; k += 1) {
      const gy = Math.round(padY + (k / 4) * ph) + 0.5;
      ctx.moveTo(padX, gy); ctx.lineTo(padX + pw, gy);
    }
    ctx.stroke();

    // Dashed zero-return baseline
    const y0 = yAt(data.y0 ?? 0.34);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(160, 185, 206, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, y0); ctx.lineTo(padX + pw, y0);
    ctx.stroke();
    ctx.restore();

    // 18 hair-thin sample trajectories
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 0.75;
    for (let s = 0; s < (data.samples || []).length; s += 1) {
      const path = data.samples[s];
      ctx.strokeStyle = `rgba(110, 224, 214, ${(0.09 + (s % 3) * 0.035).toFixed(3)})`;
      ctx.beginPath();
      for (let i = 0; i < path.length; i += 1) {
        const px = xAt(i), py = yAt(path[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // p10 / p90 quantile envelope
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    for (const [arr, alpha] of [[data.p90, 0.48], [data.p10, 0.36]]) {
      ctx.strokeStyle = `rgba(46, 196, 182, ${alpha})`;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 1) {
        const px = xAt(i), py = yAt(arr[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Glowing Gold Path (3 layered Retina passes)
    const traceGold = () => {
      ctx.beginPath();
      for (let i = 0; i < data.gold.length; i += 1) {
        const px = xAt(i), py = yAt(data.gold[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };
    ctx.strokeStyle = "rgba(240, 190, 74, 0.16)";
    ctx.lineWidth = 7.5;
    traceGold(); ctx.stroke();

    ctx.strokeStyle = "rgba(245, 200, 92, 0.42)";
    ctx.lineWidth = 3.2;
    traceGold(); ctx.stroke();

    ctx.strokeStyle = "#ffe394";
    ctx.lineWidth = 1.75;
    traceGold(); ctx.stroke();

    // Terminal luminous beacon ring
    const lastX = xAt(data.gold.length - 1);
    const lastY = yAt(data.gold[data.gold.length - 1]);
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.004);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 5 + pulse * 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(240, 190, 74, ${(0.52 - pulse * 0.36).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = "#ffe8a3";
    ctx.fill();

    // Crisp restrained top-corner legend & real verdict caption
    if (W >= 240) {
      ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
      if (W >= 500) {
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(182, 200, 216, 0.72)";
        ctx.fillText(data.captionLeft || "Gold: Observed · Teal: Bar-Permuted Nulls", 12, 18);
      }
      if (data.captionRight) {
        ctx.textAlign = "right";
        ctx.fillStyle = data.passed === false ? "rgba(232, 93, 93, 0.95)" : "rgba(46, 196, 182, 0.95)";
        ctx.fillText(data.captionRight, W - 12, 18);
      }
    }
  }

  _drawOverlayLob(data, now) {
    const ctx = this.octx;
    if (!ctx) return;
    const W = this.cssW, H = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const n = data.micro.length;
    const xAt = (i) => (i / (n - 1)) * W;
    const yAt = (v) => (1 - v) * H;

    // Subtle crisp gridlines
    ctx.strokeStyle = "rgba(120, 148, 174, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 1; k < 6; k += 1) {
      const gx = Math.round((k / 6) * W) + 0.5;
      ctx.moveTo(gx, 0); ctx.lineTo(gx, H);
    }
    for (let k = 1; k < 5; k += 1) {
      const gy = Math.round((k / 5) * H) + 0.5;
      ctx.moveTo(0, gy); ctx.lineTo(W, gy);
    }
    ctx.stroke();

    // Right-edge live Depth-of-Book Volume Profile bars
    const pBid = data.profile_bid || [];
    const pAsk = data.profile_ask || [];
    const bins = Math.max(pBid.length, pAsk.length);
    const maxBarW = Math.min(54, W * 0.105);
    const bh = H / Math.max(1, bins);
    for (let i = 0; i < bins; i += 1) {
      const yTop = H - (i + 1) * bh + 1;
      const bw = Number(pBid[i] || 0) * maxBarW;
      const aw = Number(pAsk[i] || 0) * maxBarW;
      if (bw > 0.5) {
        ctx.fillStyle = "rgba(46, 196, 182, 0.36)";
        ctx.fillRect(W - bw - 1, yTop, bw, Math.max(1.5, bh - 2));
      }
      if (aw > 0.5) {
        ctx.fillStyle = "rgba(232, 93, 93, 0.36)";
        ctx.fillRect(W - aw - 1, yTop, aw, Math.max(1.5, bh - 2));
      }
    }

    // Best Bid / Ask hairlines
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const drawCurve = (arr, color, lw) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 1) {
        const px = xAt(i), py = yAt(arr[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    };
    drawCurve(data.bid1, "rgba(46, 196, 182, 0.65)", 1.0);
    drawCurve(data.ask1, "rgba(232, 93, 93, 0.65)", 1.0);
    drawCurve(data.micro, "rgba(244, 247, 251, 0.25)", 4.2);
    drawCurve(data.micro, "#f4f7fb", 1.55);

    // Passive fill beacons with gentle expanding rings
    const fills = data.fills || [];
    for (let k = 0; k < fills.length; k += 1) {
      const f = fills[k];
      const fx = f.t * W;
      const fy = yAt(f.y);
      const phase = this.reducedMotion ? 0.35 : ((now * 0.001 + k * 0.27) % 1.0);
      ctx.beginPath();
      ctx.arc(fx, fy, 4 + phase * 9, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(240, 190, 74, ${(0.55 * (1 - phase)).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(fx, fy, 2.9 + f.qty * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = f.side === "buy" ? "#ffe394" : "#f5ba4a";
      ctx.fill();
      ctx.strokeStyle = "#07090d";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Crisp restrained top-corner caption from real L2 replay
    if (W >= 240) {
      ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
      if (W >= 500) {
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(182, 200, 216, 0.76)";
        ctx.fillText(data.captionLeft || "L2 Book Depth · White: Microprice · Gold: Fills", 12, 18);
      }
      if (data.captionRight) {
        ctx.textAlign = "right";
        ctx.fillStyle = "rgba(240, 190, 74, 0.92)";
        ctx.fillText(data.captionRight, W - 12, 18);
      }
    }
  }

  _project3D(mvp, x, y, z) {
    const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
    const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
    const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
    if (!Number.isFinite(cw) || cw <= 0.05) return null;
    return {
      x: (cx / cw * 0.5 + 0.5) * this.cssW,
      y: (0.5 - cy / cw * 0.5) * this.cssH,
    };
  }

  _drawOverlayVol(data, mvp) {
    const ctx = this.octx;
    if (!ctx) return;
    const W = this.cssW, H = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (W < 260) return;

    const metric = data.metric || "gamma";
    const lbl = metric.toUpperCase();
    const vmin = Number(data.vmin || 0);
    const vmax = Number(data.vmax || 0);
    let rangeTxt;
    if (metric === "iv") {
      rangeTxt = `IV ${(vmin * 100).toFixed(1)}%–${(vmax * 100).toFixed(1)}%`;
    } else if (metric === "theta") {
      rangeTxt = `THETA ${vmin.toFixed(1)}..${vmax.toFixed(1)}/yr`;
    } else if (metric === "gamma") {
      rangeTxt = `GAMMA ${vmin.toFixed(4)}–${vmax.toFixed(4)}`;
    } else {
      rangeTxt = `${lbl} ${vmin.toFixed(2)}–${vmax.toFixed(2)}`;
    }

    ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(218, 232, 244, 0.78)";
    ctx.fillText(rangeTxt, W - 12, 18);

    if (W >= 500) {
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(154, 174, 194, 0.62)";
      ctx.fillText("Black-Scholes · K/S 0.74–1.26 · T 22d–2.0y", 12, 18);
    }

    // 3D-projected axis labels along the two front (camera-facing) floor edges (z = -0.18)
    // K/S runs along x ∈ [-0.975, +0.975] at y = +0.98; Tenor T runs along y ∈ [-0.825, +0.825] at x = +1.10.
    if (mvp) {
      const labels = [
        { pos: [-0.92,  1.00, -0.18], text: "0.74 K/S", color: "rgba(182, 200, 216, 0.82)" },
        { pos: [ 0.0,   1.02, -0.18], text: "ATM 1.00", color: "rgba(46, 196, 182, 0.94)" },
        { pos: [ 0.90,  1.00, -0.18], text: "1.26",     color: "rgba(182, 200, 216, 0.82)" },
        { pos: [ 1.12, -0.78, -0.18], text: "22d",      color: "rgba(240, 190, 74, 0.92)" },
        { pos: [ 1.14,  0.0,  -0.18], text: "1.0y",     color: "rgba(182, 200, 216, 0.82)" },
        { pos: [ 1.10,  0.74, -0.18], text: "2.0y",     color: "rgba(182, 200, 216, 0.82)" },
      ];
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const item of labels) {
        const pt = this._project3D(mvp, item.pos[0], item.pos[1], item.pos[2]);
        if (!pt || pt.x < 18 || pt.x > W - 18 || pt.y < 28 || pt.y > H - 10) continue;
        ctx.strokeStyle = "rgba(7, 9, 13, 0.90)";
        ctx.lineWidth = 3;
        ctx.strokeText(item.text, pt.x, pt.y);
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, pt.x, pt.y);
      }
      ctx.textBaseline = "alphabetic";
    }
  }

  _drawFallback2d(data, now) {
    const ctx = this.octx || this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = "#070b10";
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    if (data.mode === "mcpt_density") this._drawOverlayMcpt(data, now);
    else if (data.mode === "lob_heat") this._drawOverlayLob(data, now);
    else this._drawOverlayVol(data);
  }

  _draw(now = performance.now()) {
    const data = this.sceneData;
    if (!data) return;
    const t0 = performance.now();

    if (!this.gl) {
      this._drawFallback2d(data, now);
      return;
    }

    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.025, 0.036, 0.055, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (data.mode === "vol_surface") {
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const dist = 3.85;
      const ex = dist * Math.cos(this.params.pitch) * Math.cos(this.params.yaw);
      const ey = dist * Math.cos(this.params.pitch) * Math.sin(this.params.yaw);
      const ez = dist * Math.sin(this.params.pitch) + 0.25;
      const proj = mat4Perspective((40 * Math.PI) / 180, aspect, 0.1, 20.0);
      const view = mat4LookAt([ex, ey, ez], [0, 0, 0.18], [0, 0, 1]);
      const mvp = mat4Mul(proj, view);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // Subtle floating reference floor grid
      gl.useProgram(this.floorProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.floorProg, "u_mvp"), false, mvp);
      gl.bindVertexArray(this.floorVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 3D Black-Scholes shaded surface
      gl.useProgram(this.surfProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.surfProg, "u_mvp"), false, mvp);
      gl.uniform3f(gl.getUniformLocation(this.surfProg, "u_cam"), ex, ey, ez);
      gl.uniform1f(gl.getUniformLocation(this.surfProg, "u_time"), this.reducedMotion ? 0.0 : now * 0.001);
      gl.uniform2f(gl.getUniformLocation(this.surfProg, "u_pointer"), this.ptrX, this.ptrY);
      gl.uniform1f(gl.getUniformLocation(this.surfProg, "u_ptr_act"), this.ptrActive);
      gl.bindVertexArray(this.surfVao);
      gl.drawElements(gl.TRIANGLES, this.surfIndexCount, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);

      this._drawOverlayVol(data, mvp);
    } else if (data.mode === "mcpt_density") {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.mcptProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.mcptTex);
      gl.uniform2f(gl.getUniformLocation(this.mcptProg, "u_res"), this.canvas.width, this.canvas.height);
      gl.uniform2f(gl.getUniformLocation(this.mcptProg, "u_tex_size"), data.nx, data.ny);
      gl.uniform1f(gl.getUniformLocation(this.mcptProg, "u_time"), this.reducedMotion ? 0.0 : now * 0.001);
      gl.uniform2f(gl.getUniformLocation(this.mcptProg, "u_pointer"), this.ptrX, this.ptrY);
      gl.uniform1f(gl.getUniformLocation(this.mcptProg, "u_ptr_act"), this.ptrActive);
      gl.bindVertexArray(this.fullVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);

      this._drawOverlayMcpt(data, now);
    } else if (data.mode === "lob_heat") {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.lobProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.lobTex);
      gl.uniform2f(gl.getUniformLocation(this.lobProg, "u_res"), this.canvas.width, this.canvas.height);
      gl.uniform2f(gl.getUniformLocation(this.lobProg, "u_tex_size"), data.nx, data.ny);
      gl.uniform1f(gl.getUniformLocation(this.lobProg, "u_time"), this.reducedMotion ? 0.0 : now * 0.001);
      gl.uniform2f(gl.getUniformLocation(this.lobProg, "u_pointer"), this.ptrX, this.ptrY);
      gl.uniform1f(gl.getUniformLocation(this.lobProg, "u_ptr_act"), this.ptrActive);
      gl.bindVertexArray(this.fullVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);

      this._drawOverlayLob(data, now);
    }

    this.onStats({ ms: performance.now() - t0, backend: this.backend, w: this.canvas.width, h: this.canvas.height });
  }

  setParams(partial) {
    if (partial.mode === "vol_surface") {
      this.externalSceneMode = false;
    }
    Object.assign(this.params, partial);
    this.canvas.style.cursor = this.params.mode === "vol_surface" ? "grab" : "default";
    this._refreshScene(false);
    this._draw(performance.now());
  }

  renderOnce(now = performance.now()) {
    this.resize();
    if (!this._refreshScene(false)) return false;
    this._draw(now);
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
      const dt = this.lastTs ? Math.min(0.05, (now - this.lastTs) * 0.001) : 0.016;
      this.lastTs = now;
      if (!this.dragging && this.params.mode === "vol_surface") {
        if (Math.abs(this.velYaw) > 0.0002) {
          this.params.yaw += this.velYaw;
          this.velYaw *= 0.92;
        } else {
          this.params.yaw += dt * 0.14;
        }
      }
      this._draw(now);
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
