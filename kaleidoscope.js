/*
 * Kaléidoscope Liquid Glass : fond dynamique de la section d'accueil (Three.js).
 *
 * Principe d'un vrai kaléidoscope : une chambre de pièces de verre est filmée, puis repliée
 * par deux miroirs. La chambre reprend les matériaux physiques des rubans (transmission,
 * réfraction, dispersion, vernis, reflets du studio softbox) : le verre est donc le même que
 * celui de l'écran de chargement, seule la symétrie est nouvelle.
 *
 * Survol : une goutte de verre liquide suit le curseur (loupe + dispersion + reflets), repousse
 * et fait tourner les pièces de la chambre (le geste est répété dans tous les secteurs), et un
 * geste circulaire fait tourner le tube.
 */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js";
import { mulberry32, createStudio, clearGlass, deepGlass } from "./glass-ribbons.js";

const TAU = Math.PI * 2;
const HALF = 1.6;    // demi-largeur de la chambre (unités monde)
const RADIUS = 1.45; // rayon de chambre visible jusqu'au coin de l'écran

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const easeOutBack = (x) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * .5 + .5;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uChamber;
  uniform vec3 uPaper;
  uniform vec2 uMouse, uVel;
  uniform float uAspect, uPx, uRot, uSeg, uScale, uLens, uRadius, uVeil, uTime;
  varying vec2 vUv;

  // Deux miroirs : l'angle est replié sur un secteur, la distance au miroir sert aux arêtes.
  vec2 fold(vec2 p, out float seam) {
    float r = length(p);
    float a = mod(atan(p.y, p.x + 1e-5) + uRot, uSeg);
    a = abs(a - uSeg * .5);
    seam = r * min(a, uSeg * .5 - a);
    return vec2(cos(a), sin(a)) * r * uScale + .5;
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    vec2 p = (vUv - .5) * vec2(uAspect, 1.);

    // Goutte de verre : cercle étiré dans le sens du mouvement (effet liquide).
    vec2 d = p - uMouse;
    float speed = length(uVel);
    vec2 dir = speed > 1e-3 ? uVel / speed : vec2(1., 0.);
    float stretch = 1. + min(speed * .5, .5);
    vec2 dl = vec2(dot(d, dir) / stretch, dot(d, vec2(-dir.y, dir.x)) * sqrt(stretch));
    float R = max(uRadius * uLens, 1e-4);
    float L = length(dl) / R;
    float L2 = L * L;
    float inside = 1. - smoothstep(1. - min(uPx / R, .5), 1., L);

    // Réfraction : centre agrandi, bord comprimé ; dispersion croissante vers le bord.
    float mag = mix(.58, 1.5, L2 * L);
    float dsp = .05 * (.35 + L2) * inside;
    vec3 k = vec3(1. - dsp, 1., 1. + dsp) * mag;
    vec3 ca = vec3(-.006, 0., .006);
    float dump, seam;
    vec3 c = vec3(
      texture2D(uChamber, fold((p + d * (k.r - 1.) * inside) * (1. + ca.r), dump)).r,
      texture2D(uChamber, fold((p + d * (k.g - 1.) * inside) * (1. + ca.g), seam)).g,
      texture2D(uChamber, fold((p + d * (k.b - 1.) * inside) * (1. + ca.b), dump)).b
    );

    // Arêtes des miroirs : filet clair et léger pied d'ombre.
    c = mix(c, vec3(1.), (1. - smoothstep(uPx * .5, uPx * 2.2, seam)) * .5);
    c *= 1. - .07 * exp(-seam / (uPx * 14.));

    // Voile papier au centre (lisibilité du titre et des logos) ; la goutte le traverse.
    vec2 e = p / vec2(.66, .24);
    c = mix(c, uPaper, uVeil * (1. - smoothstep(.45, 1.5, length(e))) * (1. - inside * .75));

    // Éclairage de la goutte : softbox en haut à gauche, rebond en bas à droite, bord épais.
    vec2 nxy = d / R;
    nxy *= min(1., L / max(length(nxy), 1e-4));
    vec3 n = normalize(vec3(nxy * 1.15, sqrt(max(1. - L2, 0.)) + .25));
    vec3 h1 = normalize(normalize(vec3(-.55, .65, .55)) + vec3(0., 0., 1.));
    vec3 h2 = normalize(normalize(vec3(.6, -.7, .4)) + vec3(0., 0., 1.));
    float fres = pow(L, 4.);
    float spec = pow(max(dot(n, h1), 0.), 70.) * 1.6 + pow(max(dot(n, h1), 0.), 10.) * .1
               + pow(max(dot(n, h2), 0.), 40.) * .45;
    float ring = smoothstep(.9, .97, L) - smoothstep(.97, 1., L);
    c *= 1. - .16 * fres * inside;
    c += vec3(.92, .96, 1.) * (spec + .14 * fres + ring * .35) * inside * uLens;
    c *= 1. - .1 * (1. - smoothstep(1., 1.55, length(dl - vec2(.018, -.04)) / R)) * (1. - inside) * uLens;

    // Épaule douce au-dessus du papier (reflets du studio), grain anti-banding, sortie sRGB.
    vec3 hi = max(c - uPaper, 0.);
    c = min(c, uPaper) + (1. - uPaper) * (1. - exp(-hi * 1.6));
    c += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) / 400.;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }
`;

/* Chambre : fond rétroéclairé + pièces de verre qui dérivent, tournent et fuient le curseur. */
function createChamber(renderer, { seed, paper, ink, accent, soft, word, low }) {
  const rand = mulberry32(seed);
  const between = (a, b) => a + (b - a) * rand();
  const sign = () => (rand() < .5 ? -1 : 1);

  const scene = new THREE.Scene();
  scene.environment = createStudio(renderer);
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 30);
  camera.position.z = HALF / Math.tan(THREE.MathUtils.degToRad(15));

  // Fond : diffuseur clair, taches aux couleurs de la DA, anneaux et mot en contour (comme le loader).
  const size = low ? 768 : 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  const backdropTexture = new THREE.CanvasTexture(canvas);
  backdropTexture.colorSpace = THREE.SRGBColorSpace;
  backdropTexture.anisotropy = 4;

  function drawBackdrop() {
    const c = size / 2;
    const glow = g.createRadialGradient(c, c, 0, c, c, size * .75);
    glow.addColorStop(0, "#ffffff");
    glow.addColorStop(1, paper);
    g.globalAlpha = 1;
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
    for (const [color, x, y, r, a] of [[accent, .28, .3, .3, .5], [soft, .74, .66, .38, .9], [accent, .68, .2, .2, .35], [soft, .22, .78, .3, .8]]) {
      const spot = g.createRadialGradient(size * x, size * y, 0, size * x, size * y, size * r);
      spot.addColorStop(0, color);
      spot.addColorStop(1, paper);
      g.globalAlpha = a;
      g.fillStyle = spot;
      g.beginPath();
      g.arc(size * x, size * y, size * r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = .16;
    g.strokeStyle = ink;
    g.lineJoin = "round";
    g.lineWidth = Math.max(2, size / 300);
    for (const r of [.2, .34, .48]) {
      g.beginPath();
      g.arc(c, c, size * r, 0, TAU);
      g.stroke();
    }
    g.font = `800 ${size * .22}px "Excon", "Avenir Next", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    if ("letterSpacing" in g) g.letterSpacing = `${-size * .011}px`;
    g.strokeText(word, c, c);
    g.globalAlpha = 1;
    backdropTexture.needsUpdate = true;
  }
  drawBackdrop();
  document.fonts?.load(`800 ${size * .22}px "Excon"`).then(drawBackdrop).catch(() => {});

  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), new THREE.MeshBasicMaterial({ map: backdropTexture, toneMapped: false }));
  backdrop.position.z = -1.4;
  scene.add(backdrop);

  const mid = "#" + new THREE.Color(soft).lerp(new THREE.Color(accent), .5).getHexString();
  const materials = [clearGlass(soft), clearGlass(soft), clearGlass(mid), deepGlass(accent)];
  const shapes = [
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.OctahedronGeometry(1, 0),
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.SphereGeometry(1, 64, 40),
    new THREE.TorusGeometry(1, .3, 48, 128),
    new THREE.CapsuleGeometry(.32, 1.2, 12, 48),
  ];

  const pieces = Array.from({ length: low ? 9 : 15 }, (_, i) => {
    const mesh = new THREE.Mesh(shapes[i % shapes.length], materials[Math.min(materials.length - 1, Math.floor(rand() * materials.length))]);
    const s = i < 3 ? between(.5, .7) : between(.2, .5);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return {
      mesh,
      scale: new THREE.Vector3(s * between(.8, 1.3), s * between(.8, 1.3), s * between(.8, 1.3)),
      radius: Math.sqrt(rand()) * 1.2,
      angle: rand() * TAU,
      orbit: between(.035, .1) * sign(),
      wob: between(.2, .5),
      wobF: between(.2, .5),
      phase: rand() * TAU,
      z: between(-.5, .35),
      rot: [rand() * TAU, rand() * TAU, rand() * TAU],
      rate: [0, 1, 2].map(() => between(.1, .4) * sign()),
      delay: between(0, .5),
      off: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      spin: 0,
      extra: 0,
    };
  });

  function update(t, dt, intro, hover) {
    for (const p of pieces) {
      const grow = easeOutBack(clamp01(intro * 1.6 - p.delay));
      const a = p.angle + p.orbit * t + p.wob * Math.sin(p.wobF * t + p.phase);
      const r = p.radius * (.55 + .45 * easeOutCubic(clamp01(intro)));
      const bx = r * Math.cos(a);
      const by = r * Math.sin(a);
      const bz = p.z + .12 * Math.sin(t * .4 + p.phase);

      // Survol : la pièce est repoussée, soulevée et lancée en rotation, puis revient en ressort.
      const dx = bx - hover.x;
      const dy = by - hover.y;
      const dist = Math.hypot(dx, dy) + 1e-3;
      const f = Math.exp(-(dist * dist) / .36) * hover.k;
      const target = { x: (dx / dist) * f * .55, y: (dy / dist) * f * .55, z: f * .7 };
      for (const axis of ["x", "y", "z"]) {
        p.vel[axis] += ((target[axis] - p.off[axis]) * 60 - p.vel[axis] * 8) * dt;
        p.off[axis] += p.vel[axis] * dt;
      }
      p.spin = p.spin * Math.exp(-dt * 1.6) + f * hover.speed * dt * 5;
      p.extra += p.spin * dt;

      p.mesh.visible = grow > .002;
      p.mesh.position.set(bx + p.off.x, by + p.off.y, bz + p.off.z);
      p.mesh.rotation.set(p.rot[0] + p.rate[0] * t + p.extra, p.rot[1] + p.rate[1] * t + p.extra * .7, p.rot[2] + p.rate[2] * t);
      p.mesh.scale.copy(p.scale).multiplyScalar(Math.max(grow, 1e-3) * (1 + f * .18));
    }
  }

  return {
    scene,
    camera,
    update,
    drawBackdrop,
    dispose() {
      shapes.forEach((shape) => shape.dispose());
      materials.forEach((material) => material.dispose());
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      backdropTexture.dispose();
      scene.environment?.dispose();
    },
  };
}

export function initKaleidoscope(page, { symmetry = 6, veil = .5, low = Math.min(innerWidth, innerHeight) < 700 || (navigator.hardwareConcurrency ?? 8) <= 4 } = {}) {
  if (!page || page.querySelector(".kaleido")) return null;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const host = document.createElement("div");
  host.className = "kaleido";
  host.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  canvas.className = "kaleido__canvas";
  host.append(canvas);
  page.prepend(host);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  } catch {
    host.remove();
    return null;
  }

  const css = getComputedStyle(document.documentElement);
  const token = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const paper = token("--paper", "#f7f6f2");
  const seg = TAU / symmetry;
  const seed = (Math.random() * 2 ** 31) | 0;

  const chamber = createChamber(renderer, { seed, paper, ink: token("--ink", "#000000"), accent: token("--accent", "#0C04FF"), soft: token("--accent-soft", "#CDF2FF"), word: "Karbonn", low });
  const target = new THREE.WebGLRenderTarget(low ? 768 : 1024, low ? 768 : 1024, { type: THREE.HalfFloatType, samples: low ? 0 : 4 });

  const uniforms = {
    uChamber: { value: target.texture },
    uPaper: { value: new THREE.Color(paper) },
    uMouse: { value: new THREE.Vector2() },
    uVel: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
    uPx: { value: .002 },
    uRot: { value: 0 },
    uSeg: { value: seg },
    uScale: { value: 1 },
    uLens: { value: 0 },
    uRadius: { value: .15 },
    uVeil: { value: veil },
    uTime: { value: 0 },
  };
  const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, toneMapped: false, depthTest: false, depthWrite: false }));
  post.frustumCulled = false;
  const postScene = new THREE.Scene();
  postScene.add(post);
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const abort = new AbortController();
  const { signal } = abort;
  let aspect = 1;
  let corner = 1;
  let client = null;
  let raf = 0;
  let last = 0;
  let clock = Math.random() * 30;
  let intro = reduced ? 1 : 0;
  let rot = 0;
  let omega = reduced ? 0 : 3.2; // le tube prend de la vitesse puis se calme à l'ouverture
  let lens = 0;
  let visible = true;
  let ready = false;
  const pointer = { x: 0, y: 0, vx: 0, vy: 0 };
  const hover = { x: 0, y: 0, k: 0, speed: 0 };

  function resize() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, low ? 1.5 : 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    aspect = w / h;
    corner = .5 * Math.hypot(aspect, 1);
    uniforms.uAspect.value = aspect;
    uniforms.uPx.value = 1.5 / (h * dpr);
    uniforms.uScale.value = RADIUS / corner / (2 * HALF);
  }

  function render(dt) {
    clock += dt;
    intro = clamp01(intro + dt / 2.6);

    // Pointeur dans le repère de l'écran (centré, hauteur = 1), recalculé à chaque image (le défilement le déplace).
    const box = host.getBoundingClientRect();
    let hit = false;
    let tx = pointer.x;
    let ty = pointer.y;
    if (client && !reduced) {
      const u = (client.x - box.left) / box.width;
      const v = 1 - (client.y - box.top) / box.height;
      hit = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      if (hit) {
        tx = (u - .5) * aspect;
        ty = v - .5;
      }
    }
    if (hit && lens < .02) {
      pointer.x = tx;
      pointer.y = ty;
    }
    const follow = 1 - Math.exp(-dt * 18);
    const nx = pointer.x + (tx - pointer.x) * follow;
    const ny = pointer.y + (ty - pointer.y) * follow;
    const blend = 1 - Math.exp(-dt * 10);
    pointer.vx += ((nx - pointer.x) / dt - pointer.vx) * blend;
    pointer.vy += ((ny - pointer.y) / dt - pointer.vy) * blend;
    pointer.x = nx;
    pointer.y = ny;
    lens = clamp01(lens + dt * (hit ? 3.2 : -2.6));

    // Un geste circulaire autour du centre fait tourner le tube, avec inertie.
    if (hit) omega += ((pointer.x * pointer.vy - pointer.y * pointer.vx) / (pointer.x ** 2 + pointer.y ** 2 + .06)) * 1.2 * dt;
    omega = Math.max(-3.5, Math.min(3.5, omega * Math.exp(-dt * 1.4)));
    rot += (.04 + omega) * dt;

    // Même repli que le shader : le point survolé est ramené dans la chambre.
    let a = (Math.atan2(pointer.y, pointer.x) + rot) % seg;
    if (a < 0) a += seg;
    a = Math.abs(a - seg / 2);
    const rr = Math.hypot(pointer.x, pointer.y) * (RADIUS / corner);
    hover.x = rr * Math.cos(a);
    hover.y = rr * Math.sin(a);
    hover.k = lens;
    hover.speed = Math.min(Math.hypot(pointer.vx, pointer.vy), 3);

    chamber.update(clock, dt, intro, hover);
    renderer.setRenderTarget(target);
    renderer.render(chamber.scene, chamber.camera);
    renderer.setRenderTarget(null);

    uniforms.uRot.value = rot;
    uniforms.uTime.value = clock;
    uniforms.uMouse.value.set(pointer.x, pointer.y);
    uniforms.uVel.value.set(pointer.vx, pointer.vy);
    uniforms.uLens.value = easeOutBack(lens);
    renderer.render(postScene, postCamera);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, Math.max(.001, (now - last) / 1000));
    last = now;
    render(dt);
  }

  function sync() {
    const run = ready && visible && !document.hidden && !reduced;
    if (run && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  const track = (event) => { client = { x: event.clientX, y: event.clientY }; };
  const release = (event) => { if (event.type === "pointerleave" || event.pointerType !== "mouse") client = null; };
  page.addEventListener("pointermove", track, { passive: true, signal });
  page.addEventListener("pointerdown", track, { passive: true, signal });
  page.addEventListener("pointerleave", release, { signal });
  page.addEventListener("pointerup", release, { signal });
  page.addEventListener("pointercancel", release, { signal });
  document.addEventListener("visibilitychange", sync, { signal });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(host);
  new ResizeObserver(() => { resize(); if (ready && !raf) render(.016); }).observe(host);
  document.fonts?.ready.then(() => chamber.drawBackdrop());
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    ready = false;
    sync();
    host.classList.remove("is-on");
  }, { signal });

  resize();

  // Démarre à l'ouverture de l'écran de chargement : shaders compilés d'avance, puis apparition.
  (window.karbonnLoader?.ready ?? Promise.resolve()).then(async () => {
    try {
      renderer.setRenderTarget(target);
      await renderer.compileAsync?.(chamber.scene, chamber.camera);
      renderer.setRenderTarget(null);
      await renderer.compileAsync?.(postScene, postCamera);
    } catch { renderer.setRenderTarget(null); }
    if (signal.aborted) return;
    ready = true;
    render(.016);
    requestAnimationFrame(() => host.classList.add("is-on"));
    sync();
  });

  return {
    dispose() {
      abort.abort();
      cancelAnimationFrame(raf);
      chamber.dispose();
      target.dispose();
      post.geometry.dispose();
      post.material.dispose();
      renderer.dispose();
      host.remove();
    },
  };
}
