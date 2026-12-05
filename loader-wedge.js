/* Écran de chargement : pointe bleue partie du bord gauche qui remplit l'écran de gauche à droite.
   Même post-traitement que le globe des études de cas : flou directionnel plus fort sur les bords
   et aberration chromatique, pilotés par la vitesse de la pointe. */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js";

const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragment = /* glsl */ `
  precision highp float;
  uniform vec2 uRes;
  uniform float uTip;
  uniform float uHalf;
  uniform float uInvert;
  uniform vec2 uVel;
  uniform float uZoom;
  uniform vec3 uColor;
  uniform vec3 uPaper;
  varying vec2 vUv;

  // Pointe : base sur le bord gauche, flancs concaves qui se rejoignent en x = uTip.
  float shape(vec2 uv) {
    float aspect = uRes.x / uRes.y;
    vec2 p = vec2(uv.x * aspect, uv.y - 0.5);
    float h = uHalf * pow(clamp(1.0 - p.x / max(uTip, 1e-4), 0.0, 1.0), 2.2);
    float aa = 1.5 / uRes.y;
    float m = 1.0 - smoothstep(-aa, aa, abs(p.y) - h + aa);
    return mix(m, 1.0 - m, uInvert);
  }

  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c * vec2(uRes.x / uRes.y, 1.0));
    float edge = smoothstep(0.08, 0.78, r);
    vec2 dir = uVel * (0.4 + 1.1 * edge) + c * uZoom * edge * 0.16;
    float ca = (length(uVel) * 0.8 + uZoom * 0.02) * (0.25 + edge);
    vec2 caDir = normalize(c + 1e-5) * ca;
    float acc = 0.0;
    float total = 0.0;
    for (int i = 0; i < 10; i++) {
      float t = float(i) / 9.0 * 2.0 - 1.0;
      float w = 1.0 - abs(t) * 0.55;
      acc += shape(vUv + dir * t) * w;
      total += w;
    }
    float g = acc / total;
    vec3 m = vec3(shape(vUv + caDir) * 0.65 + g * 0.35, g, shape(vUv - caDir) * 0.65 + g * 0.35);
    float a = max(m.r, max(m.g, m.b));
    // Mélange canal par canal sur le papier, renvoyé en alpha prémultiplié.
    gl_FragColor = vec4(uPaper * (a - m) + uColor * m, a);
  }
`;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createWedge(root) {
  const canvas = document.createElement("canvas");
  canvas.className = "loader__canvas";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);

  const css = getComputedStyle(document.documentElement);
  const color = (name, fallback) => new THREE.Color().setStyle(css.getPropertyValue(name).trim() || fallback, THREE.LinearSRGBColorSpace);
  const uniforms = {
    uRes: { value: new THREE.Vector2(1, 1) },
    uTip: { value: 0 },
    uHalf: { value: 0 },
    uInvert: { value: 0 },
    uVel: { value: new THREE.Vector2() },
    uZoom: { value: 0 },
    uColor: { value: color("--accent", "#0C04FF") },
    uPaper: { value: color("--paper", "#f7f6f2") },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false,
  })));
  root.prepend(canvas);

  let width = 0;
  let height = 0;
  function fit() {
    if (width === innerWidth && height === innerHeight) return;
    width = innerWidth;
    height = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    uniforms.uRes.value.set(width * dpr, height * dpr);
  }

  let last = null;
  // u : 0 → pointe absente, 1 → écran entièrement couvert (ou entièrement découvert si invert).
  function draw(u, invert = false, dt = 16.7) {
    fit();
    const aspect = width / height;
    const tip = aspect * 2.95 * u ** 1.6;
    const half = 2.6 * u ** 2.2 + 0.04 * u;
    const frame = 16.7 / Math.max(dt, 1);
    const vx = last ? ((tip - last.tip) / aspect) * 2.6 * frame : 0;
    const zoom = last ? (half - last.half) * 12 * frame : 0;
    last = { tip, half };
    uniforms.uTip.value = tip;
    uniforms.uHalf.value = half;
    uniforms.uInvert.value = invert ? 1 : 0;
    uniforms.uVel.value.set(Math.min(0.18, Math.max(0, vx)), 0);
    uniforms.uZoom.value = Math.min(2, Math.max(0, zoom));
    renderer.render(scene, camera);
  }

  function play({ invert = false, duration = 1000 } = {}) {
    last = null;
    return new Promise((resolve) => {
      const start = performance.now();
      let prev = start;
      function tick(now) {
        const t = Math.min(1, (now - start) / duration);
        draw(easeInOut(t), invert, now - prev);
        prev = now;
        if (t < 1) return requestAnimationFrame(tick);
        last = null;
        draw(1, invert);
        resolve();
      }
      draw(0, invert);
      requestAnimationFrame(tick);
    });
  }

  return { draw: (u, invert) => { last = null; draw(u, invert); }, play };
}
