/*
 * Page À propos : nuage d'encre bleue (même simulation de fluide GPU que le CTA « Discutons »,
 * cta-wave.js). L'encre ne s'évapore pas : à chaque image elle est rappelée vers la forme du
 * chapitre (manifeste, valeurs, portraits, point d'interrogation). Au changement de chapitre, la forme
 * se dissout en tourbillons et la suivante monte dans le sens du défilement. Le pointeur pousse
 * l'encre et laisse une traînée qui se résorbe. Post-traitement identique au globe des études de
 * cas : flou de mouvement plus fort sur les bords et aberration chromatique.
 */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js";

const SIM_HEIGHT = 128;
const PRESSURE_ITERATIONS = 20;
const REST_RATE = 4.4;

const baseVertex = /* glsl */ `
  uniform vec2 texelSize;
  varying vec2 vUv, vL, vR, vT, vB;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    vL = vUv - vec2(texelSize.x, 0.0);
    vR = vUv + vec2(texelSize.x, 0.0);
    vT = vUv + vec2(0.0, texelSize.y);
    vB = vUv - vec2(0.0, texelSize.y);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const head = "precision highp float;\nvarying vec2 vUv, vL, vR, vT, vB;\n";

const shaders = {
  splat: `${head}
    uniform sampler2D uTarget;
    uniform float aspect;
    uniform vec3 color;
    uniform vec2 point;
    uniform float radius;
    void main() {
      vec2 p = vUv - point;
      p.x *= aspect;
      gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + exp(-dot(p, p) / radius) * color, 1.0);
    }`,
  // Agitation permanente (le nuage respire) + vent dans le sens du défilement.
  force: `${head}
    uniform sampler2D uVelocity;
    uniform float dt, amp, time, aspect;
    uniform vec2 wind;
    void main() {
      vec2 p = vUv * vec2(aspect, 1.0);
      vec2 f = vec2(
        sin(p.y * 7.0 + time * 0.7) + 0.5 * sin(p.y * 13.0 - time * 1.3 + p.x * 3.0),
        cos(p.x * 6.0 - time * 0.6) + 0.5 * cos(p.x * 11.0 + time * 1.1 - p.y * 4.0)
      );
      gl_FragColor = vec4(texture2D(uVelocity, vUv).xy + (f * amp + wind) * dt, 0.0, 1.0);
    }`,
  advect: `${head}
    uniform sampler2D uVelocity, uSource;
    uniform vec2 velTexel;
    uniform float dt, dissipation;
    void main() {
      vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * velTexel;
      gl_FragColor = texture2D(uSource, coord) / (1.0 + dissipation * dt);
    }`,
  curl: `${head}
    uniform sampler2D uVelocity;
    void main() {
      float c = texture2D(uVelocity, vR).y - texture2D(uVelocity, vL).y - texture2D(uVelocity, vT).x + texture2D(uVelocity, vB).x;
      gl_FragColor = vec4(0.5 * c, 0.0, 0.0, 1.0);
    }`,
  vorticity: `${head}
    uniform sampler2D uVelocity, uCurl;
    uniform float curl, dt;
    void main() {
      float L = texture2D(uCurl, vL).x, R = texture2D(uCurl, vR).x, T = texture2D(uCurl, vT).x, B = texture2D(uCurl, vB).x;
      float C = texture2D(uCurl, vUv).x;
      vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
      force = force / (length(force) + 0.0001) * curl * C;
      force.y *= -1.0;
      vec2 vel = texture2D(uVelocity, vUv).xy + force * dt;
      gl_FragColor = vec4(clamp(vel, -1000.0, 1000.0), 0.0, 1.0);
    }`,
  divergence: `${head}
    uniform sampler2D uVelocity;
    void main() {
      vec2 C = texture2D(uVelocity, vUv).xy;
      float L = vL.x < 0.0 ? -C.x : texture2D(uVelocity, vL).x;
      float R = vR.x > 1.0 ? -C.x : texture2D(uVelocity, vR).x;
      float T = vT.y > 1.0 ? -C.y : texture2D(uVelocity, vT).y;
      float B = vB.y < 0.0 ? -C.y : texture2D(uVelocity, vB).y;
      gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
    }`,
  scale: `${head}
    uniform sampler2D uTexture;
    uniform float value;
    void main() { gl_FragColor = value * texture2D(uTexture, vUv); }`,
  pressure: `${head}
    uniform sampler2D uPressure, uDivergence;
    void main() {
      float p = texture2D(uPressure, vL).x + texture2D(uPressure, vR).x + texture2D(uPressure, vT).x + texture2D(uPressure, vB).x;
      gl_FragColor = vec4((p - texture2D(uDivergence, vUv).x) * 0.25, 0.0, 0.0, 1.0);
    }`,
  gradient: `${head}
    uniform sampler2D uPressure, uVelocity;
    void main() {
      vec2 g = vec2(texture2D(uPressure, vR).x - texture2D(uPressure, vL).x, texture2D(uPressure, vT).x - texture2D(uPressure, vB).x);
      gl_FragColor = vec4(texture2D(uVelocity, vUv).xy - g, 0.0, 1.0);
    }`,
  // Rappel de l'encre vers la forme : la nouvelle forme gagne du terrain en vague (sens du défilement).
  form: `${head}
    uniform sampler2D uDye, uMaskA, uMaskB;
    uniform float uMix, rate, flip;
    void main() {
      float y = mix(vUv.y, 1.0 - vUv.y, flip);
      float delay = 0.5 * clamp(y * 0.75 + 0.25 * (0.5 + 0.5 * sin(vUv.x * 9.0 + vUv.y * 4.0)), 0.0, 1.0);
      float m = clamp((uMix - delay) / 0.5, 0.0, 1.0);
      m = m * m * (3.0 - 2.0 * m);
      float target = mix(texture2D(uMaskA, vUv).r, texture2D(uMaskB, vUv).r, m);
      float d = texture2D(uDye, vUv).r;
      gl_FragColor = vec4(vec3(d + (target - d) * rate), 1.0);
    }`,
  display: `${head}
    uniform sampler2D uDye;
    uniform vec3 uPaper, uInk, uSoft;
    uniform vec2 uRes;
    uniform float uTone;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float d = texture2D(uDye, vUv).r;
      // Deux bleus : un halo bleu pâle (#CDF2FF) enveloppe l'encre, le bleu profond (#0C04FF) fait le cœur.
      // Photos : rendu tonal, le bleu pâle pour les zones claires, le bleu profond pour les ombres.
      float halo = mix(smoothstep(0.02, 0.2, d), smoothstep(0.02, 0.35, d), uTone);
      float m = mix(smoothstep(0.14, 0.52, d), smoothstep(0.3, 0.95, d), uTone);
      vec3 col = mix(uPaper, uSoft, halo);
      col = mix(col, uInk, m);
      col += (hash(vUv * uRes) - 0.5) * 0.04 * m * (1.0 - m) * 4.0;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const postVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Même passe que cases-globe.js : flou directionnel renforcé sur les bords + aberration chromatique.
const postFragment = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uVel;
  uniform float uZoom;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c * vec2(uAspect, 1.0));
    float edge = smoothstep(0.08, 0.78, r);
    vec2 dir = uVel * (0.4 + 1.1 * edge) + c * uZoom * edge * 0.16;
    float ca = (length(uVel) * 0.45 + uZoom * 0.007) * (0.25 + edge);
    vec2 caDir = normalize(c + 1e-5) * ca;
    vec4 acc = vec4(0.0);
    float total = 0.0;
    for (int i = 0; i < 8; i++) {
      float t = float(i) / 7.0 - 0.5;
      float w = 1.0 - abs(t) * 1.4;
      acc += texture2D(tScene, vUv + dir * t) * w;
      total += w;
    }
    vec4 blurred = acc / total;
    blurred.r = texture2D(tScene, vUv + caDir).r * 0.65 + blurred.r * 0.35;
    blurred.b = texture2D(tScene, vUv - caDir).b * 0.65 + blurred.b * 0.35;
    gl_FragColor = blurred;
  }
`;

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Formes : masques en niveaux de gris (blanc = encre) ---------- */

function textCanvas(lines) {
  const size = 220;
  const font = `800 ${size}px "Excon", "Avenir Next", system-ui, sans-serif`;
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = font;
  if ("letterSpacing" in probe) probe.letterSpacing = `${-0.04 * size}px`;
  const lineHeight = size * 0.9;
  const width = Math.ceil(Math.max(...lines.map((line) => probe.measureText(line).width)) + size * 0.2);
  const cnv = document.createElement("canvas");
  cnv.width = width;
  cnv.height = Math.ceil(lines.length * lineHeight + size * 0.2);
  const ctx = cnv.getContext("2d");
  ctx.font = font;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${-0.04 * size}px`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff";
  lines.forEach((line, i) => ctx.fillText(line, width / 2, size * 0.1 + (i + 0.8) * lineHeight));
  return cnv;
}

// Portraits abstraits (repli sans photo) : tête, épaules et motifs ; les découpes laissent voir le papier.
function portraitCanvas(variant, seed) {
  const rand = mulberry32(seed);
  const cnv = document.createElement("canvas");
  cnv.width = 600;
  cnv.height = 720;
  const ctx = cnv.getContext("2d");
  const hx = 300 + (rand() - 0.5) * 30;
  const hy = 260 + (rand() - 0.5) * 20;
  const hr = 150 + rand() * 20;
  const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  const cut = (draw) => { ctx.save(); ctx.globalCompositeOperation = "destination-out"; draw(); ctx.restore(); };
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(300, 760, 270, 300, 0, Math.PI, 0);
  ctx.fill();
  if (variant === 0) {
    circle(hx, hy, hr);
    cut(() => { ctx.fillRect(hx - hr * 0.6, hy - 18, hr * 1.2, 22); ctx.fillRect(hx - 4, hy - hr, 8, hr * 2); });
  } else if (variant === 1) {
    circle(hx + hr * 0.8, hy - hr * 0.7, hr * 0.62);
    circle(hx, hy, hr);
    cut(() => { for (let y = hy + 10; y < hy + hr; y += 24) ctx.fillRect(hx - hr, y, hr * 2, 10); });
  } else {
    for (let r = hr, i = 0; r > 10; r -= 26, i++) {
      if (i % 2) cut(() => circle(hx, hy, r)); else circle(hx, hy, r);
    }
  }
  return cnv;
}

// Photo détourée → densité d'encre : zones sombres pleines, peau en encre légère.
function photoCanvas(img) {
  const height = Math.min(900, img.naturalHeight);
  const width = Math.round((img.naturalWidth / img.naturalHeight) * height);
  const cnv = document.createElement("canvas");
  cnv.width = width;
  cnv.height = height;
  const ctx = cnv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    const v = d[i + 3] < 128 || l > 0.96 ? 0 : Math.round(255 * (0.16 + 0.84 * (1 - l) ** 0.85));
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return cnv;
}

// Boîtes de mise en page (fractions de l'écran, centre et taille) selon l'orientation.
const LAYOUT = {
  wide: { hero: [0, 0.06, 0.84, 0.6], value: [0, 0.1, 0.82, 0.34], team: [0.2, 0.02, 0.36, 0.7], question: [0, 0.02, 0.42, 0.68] },
  tall: { hero: [0, 0.14, 0.9, 0.38], value: [0, 0.16, 0.9, 0.2], team: [0, 0.14, 0.78, 0.46], question: [0, 0.02, 0.5, 0.56] },
};

function drawMask(spec, W, H) {
  const cnv = document.createElement("canvas");
  cnv.width = W;
  cnv.height = H;
  const ctx = cnv.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const layout = W / H >= 1 ? LAYOUT.wide : LAYOUT.tall;
  const [x, y, w, h] = layout[spec.type === "portrait" ? "team" : spec.box];
  const source = spec.type === "portrait"
    ? (spec.image ? photoCanvas(spec.image) : portraitCanvas(spec.variant, spec.seed))
    : textCanvas(spec.lines);
  const scale = Math.min((w * W) / source.width, (h * H) / source.height);
  const dw = source.width * scale;
  const dh = source.height * scale;
  ctx.filter = `blur(${Math.max(1, Math.round(H * 0.002))}px)`;
  ctx.drawImage(source, (0.5 + x) * W - dw / 2, (0.5 - y) * H - dh / 2, dw, dh);
  return cnv;
}

/* ---------- Rendu ---------- */

export function createAboutScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: "high-performance" });
  renderer.autoClear = false;
  const css = getComputedStyle(document.documentElement);
  const color = (name, fallback) => new THREE.Color().setStyle(css.getPropertyValue(name).trim() || fallback, THREE.LinearSRGBColorSpace);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  scene.add(quad);

  const materials = Object.fromEntries(Object.entries(shaders).map(([name, fragmentShader]) => [name, new THREE.ShaderMaterial({
    vertexShader: baseVertex,
    fragmentShader,
    uniforms: {
      texelSize: { value: new THREE.Vector2() }, velTexel: { value: new THREE.Vector2() },
      uTarget: { value: null }, uVelocity: { value: null }, uSource: { value: null }, uCurl: { value: null },
      uTexture: { value: null }, uPressure: { value: null }, uDivergence: { value: null }, uDye: { value: null },
      uMaskA: { value: null }, uMaskB: { value: null },
      aspect: { value: 1 }, color: { value: new THREE.Vector3() }, point: { value: new THREE.Vector2() }, radius: { value: 0.01 },
      dt: { value: 0.016 }, dissipation: { value: 1 }, curl: { value: 22 }, value: { value: 0.8 },
      amp: { value: 0 }, time: { value: 0 }, wind: { value: new THREE.Vector2() },
      uMix: { value: 0 }, rate: { value: 0 }, flip: { value: 0 }, uTone: { value: 0 },
      uPaper: { value: color("--paper", "#f7f6f2") }, uInk: { value: color("--accent", "#0C04FF") }, uSoft: { value: color("--accent-soft", "#CDF2FF") }, uRes: { value: new THREE.Vector2() },
    },
    depthTest: false,
    depthWrite: false,
  })]));

  const postUniforms = { tScene: { value: null }, uVel: { value: new THREE.Vector2() }, uZoom: { value: 0 }, uAspect: { value: 1 } };
  const postMaterial = new THREE.ShaderMaterial({ vertexShader: postVertex, fragmentShader: postFragment, uniforms: postUniforms, depthTest: false, depthWrite: false });

  const target = (w, h, type = THREE.HalfFloatType) => new THREE.WebGLRenderTarget(w, h, {
    type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
  });
  const double = (w, h) => ({ read: target(w, h), write: target(w, h), swap() { [this.read, this.write] = [this.write, this.read]; } });

  let fbos = null;
  let display = null;
  const sim = new THREE.Vector2();
  const dye = new THREE.Vector2();
  let aspect = 1;

  function pass(name, output, set = {}) {
    const material = materials[name];
    for (const [key, value] of Object.entries(set)) {
      const uniform = material.uniforms[key];
      if (value?.isVector2 || value?.isVector3) uniform.value.copy(value);
      else uniform.value = value;
    }
    quad.material = material;
    renderer.setRenderTarget(output);
    renderer.render(scene, camera);
  }

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    aspect = w / h;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    if (fbos) Object.values(fbos).forEach((f) => (f.read ? [f.read, f.write] : [f]).forEach((t) => t.dispose()));
    display?.dispose();
    const dyeHeight = Math.min(720, Math.round(h * dpr * 0.75));
    sim.set(Math.max(16, Math.round(SIM_HEIGHT * aspect)), SIM_HEIGHT);
    dye.set(Math.max(32, Math.round(dyeHeight * aspect)), dyeHeight);
    fbos = {
      velocity: double(sim.x, sim.y),
      pressure: double(sim.x, sim.y),
      dye: double(dye.x, dye.y),
      divergence: target(sim.x, sim.y),
      curl: target(sim.x, sim.y),
    };
    display = target(Math.round(w * dpr), Math.round(h * dpr), THREE.UnsignedByteType);
    postUniforms.tScene.value = display.texture;
    postUniforms.uAspect.value = aspect;
    materials.display.uniforms.uRes.value.set(w * dpr, h * dpr);
    renderer.setClearColor(0x000000, 1);
    for (const f of [fbos.velocity, fbos.pressure, fbos.dye]) {
      for (const t of [f.read, f.write]) { renderer.setRenderTarget(t); renderer.clear(); }
    }
  }
  resize();

  let shapes = [];
  function build(specs) {
    shapes.forEach((s) => s.texture.dispose());
    shapes = specs.map((spec) => {
      const texture = new THREE.CanvasTexture(drawMask(spec, dye.x, dye.y));
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      return { texture, tone: spec.type === "portrait" && spec.image ? 1 : 0 };
    });
  }

  const simTexel = () => new THREE.Vector2(1 / sim.x, 1 / sim.y);
  const dyeTexel = () => new THREE.Vector2(1 / dye.x, 1 / dye.y);

  function splat(x, y, vx, vy, amount, radius) {
    pass("splat", fbos.velocity.write, { texelSize: simTexel(), uTarget: fbos.velocity.read.texture, aspect, point: new THREE.Vector2(x, y), color: new THREE.Vector3(vx, vy, 0), radius });
    fbos.velocity.swap();
    if (!amount) return;
    pass("splat", fbos.dye.write, { texelSize: dyeTexel(), uTarget: fbos.dye.read.texture, aspect, point: new THREE.Vector2(x, y), color: new THREE.Vector3(amount, 0, 0), radius });
    fbos.dye.swap();
  }

  let lastPointer = null;
  let lastTime = 0;

  // state : index et mix du chapitre, temps, intro (0→1), vitesse de défilement, pointeur [-1, 1].
  function render(state) {
    if (!shapes.length) return;
    const dt = Math.min(Math.max(state.time - lastTime, 1 / 120), 1 / 30);
    lastTime = state.time;
    const a = shapes[state.index];
    const b = shapes[Math.min(shapes.length - 1, state.index + 1)];
    const k = Math.sin(Math.PI * state.mix);
    const st = simTexel();

    // Agitation : faible au repos, forte pendant les transitions et l'arrivée de la page.
    pass("force", fbos.velocity.write, {
      texelSize: st, uVelocity: fbos.velocity.read.texture, dt, aspect, time: state.time,
      amp: 17 + 520 * k + 420 * (1 - state.intro),
      wind: new THREE.Vector2(0, state.velocity * sim.y * 30),
    });
    fbos.velocity.swap();

    // Pointeur : agite très légèrement l'encre, sans en déposer.
    const p = state.pointer;
    if (p.inside && lastPointer?.inside) {
      const dx = (p.x - lastPointer.x) / 2;
      const dy = (p.y - lastPointer.y) / 2;
      if (Math.abs(dx) + Math.abs(dy) > 1e-4) {
        const vx = Math.max(-90, Math.min(90, ((dx * sim.x) / dt) * 0.4));
        const vy = Math.max(-90, Math.min(90, ((dy * sim.y) / dt) * 0.4));
        splat((p.x + 1) / 2, (p.y + 1) / 2, vx, vy, 0, 0.004);
      }
    }
    lastPointer = { ...p };

    pass("curl", fbos.curl, { texelSize: st, uVelocity: fbos.velocity.read.texture });
    pass("vorticity", fbos.velocity.write, { texelSize: st, uVelocity: fbos.velocity.read.texture, uCurl: fbos.curl.texture, curl: 15 + 25 * k, dt });
    fbos.velocity.swap();
    pass("divergence", fbos.divergence, { texelSize: st, uVelocity: fbos.velocity.read.texture });
    pass("scale", fbos.pressure.write, { texelSize: st, uTexture: fbos.pressure.read.texture, value: 0.8 });
    fbos.pressure.swap();
    for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
      pass("pressure", fbos.pressure.write, { texelSize: st, uPressure: fbos.pressure.read.texture, uDivergence: fbos.divergence.texture });
      fbos.pressure.swap();
    }
    pass("gradient", fbos.velocity.write, { texelSize: st, uPressure: fbos.pressure.read.texture, uVelocity: fbos.velocity.read.texture });
    fbos.velocity.swap();
    pass("advect", fbos.velocity.write, { texelSize: st, velTexel: st, uVelocity: fbos.velocity.read.texture, uSource: fbos.velocity.read.texture, dt, dissipation: 0.9 });
    fbos.velocity.swap();
    pass("advect", fbos.dye.write, { texelSize: dyeTexel(), velTexel: st, uVelocity: fbos.velocity.read.texture, uSource: fbos.dye.read.texture, dt, dissipation: 0.05 });
    fbos.dye.swap();

    // Rappel vers la forme : plus lâche pendant la transition pour laisser vivre les tourbillons.
    const rate = REST_RATE * (0.15 + 0.85 * state.intro) * (1 - 0.78 * k);
    pass("form", fbos.dye.write, {
      texelSize: dyeTexel(), uDye: fbos.dye.read.texture, uMaskA: a.texture, uMaskB: b.texture,
      uMix: state.mix, flip: state.velocity < 0 ? 1 : 0, rate: 1 - Math.exp(-rate * dt),
    });
    fbos.dye.swap();

    pass("display", display, { uDye: fbos.dye.read.texture, uTone: a.tone + (b.tone - a.tone) * state.mix });

    postUniforms.uVel.value.set(0, -state.velocity * 1.8).clampLength(0, 0.12);
    postUniforms.uZoom.value = k * 0.9 + (1 - state.intro) * 0.8;
    quad.material = postMaterial;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }

  return { resize, build, render };
}
