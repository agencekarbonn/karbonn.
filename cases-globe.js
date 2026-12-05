/* Globe des études de cas (Three.js) : sphère quadrillée, grappes de visuels collées à la surface,
   rotation à la souris avec inertie, survol en relief, et « décollement » des visuels vers la page projet. */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js";
import { CLUSTER_H, CLUSTER_W, TILE_LAYOUT } from "./cases-data.js";
import { paintTile } from "./cases-art.js";

const R = 10;
const UNIT = 0.42; // hauteur d'un visuel sur le globe (unités monde)
const CAM_DIST = 15.6;
const CAM_PITCH = THREE.MathUtils.degToRad(15);
const FLIGHT_DEPTH = 3; // distance caméra du plan où les visuels se posent
const LAT_LIMIT = 34;
const ROW_STEP = 10.4;
const ATLAS_ROW = 240;
const ATLAS_PAD = 8;

const raw = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 4;

const tileVertex = /* glsl */ `
  uniform float uR;
  uniform mat4 uGlobe;
  uniform float uTime;
  uniform float uIntro;
  uniform vec2 uHoverA;
  uniform vec2 uHoverB;
  uniform float uSel;
  uniform float uSelHide;
  uniform float uPeel;
  uniform float uFlight;
  uniform float uScatter;
  uniform float uShadow;
  uniform float uSpeed;
  uniform vec3 uFC[6];
  uniform vec3 uFR[6];
  uniform vec3 uFU[6];
  attribute vec3 aCenter;
  attribute vec4 aRect;
  attribute vec4 aUv;
  attribute vec4 aMeta;
  varying vec2 vUv;
  varying vec2 vLocal;
  varying float vAspect;
  varying float vFade;
  varying float vLift;
  varying float vK;
  varying float vHide;
  varying float vDim;

  void main() {
    vec2 uvl = position.xy + 0.5;
    vUv = aUv.xy + uvl * aUv.zw;
    vLocal = uvl;
    vAspect = aRect.z / aRect.w;
    float id = aMeta.x;
    float tile = aMeta.y;
    bool selected = abs(id - uSel) < 0.5;

    vec3 C = aCenter;
    vec3 E = normalize(cross(vec3(0.0, 1.0, 0.0), C));
    vec3 N = cross(C, E);

    float hover = abs(id - uHoverA.x) < 0.5 ? uHoverA.y : 0.0;
    hover = max(hover, abs(id - uHoverB.x) < 0.5 ? uHoverB.y : 0.0);
    float lift = clamp(hover * 1.6 - tile * 0.11, 0.0, 1.0);
    lift = lift * lift * (3.0 - 2.0 * lift);
    // en rotation rapide, toutes les grappes se soulèvent légèrement (ombres portées)
    lift = max(lift, uSpeed * (0.45 + 0.25 * fract(id * 0.618)));
    vLift = lift;

    float appear = clamp((uIntro - aMeta.z) / 0.42, 0.0, 1.0);
    float drop = 1.0 - pow(1.0 - appear, 3.0);

    float scatter = selected ? 0.0 : uScatter;
    vDim = scatter;

    float grow = 1.0 + 0.07 * lift;
    vec2 local = aRect.xy * (1.0 + 0.05 * lift) + position.xy * aRect.zw * grow;
    if (uShadow > 0.5) local += vec2(0.05, -0.09) * lift + position.xy * aRect.zw * 0.12 * lift;
    vec3 dir = normalize(C * uR + E * local.x + N * local.y);
    float wave = sin(uTime * 2.2 + tile * 1.3 + id) * 0.018 * lift;
    float height = uR + 0.012;
    if (uShadow < 0.5) height += lift * 0.34 + wave + (1.0 - drop) * 2.6 - scatter * 0.12;
    vec3 sp = (uGlobe * vec4(dir * height, 1.0)).xyz;
    vec3 world = sp;

    vK = 0.0;
    if (uFlight > 0.5) {
      int i = int(tile + 0.5);
      vec3 fp = uFC[i] + uFR[i] * position.x * 2.0 + uFU[i] * position.y * 2.0;
      float w = (1.0 - uvl.x) * 0.55 + uvl.y * 0.45;
      float k = clamp(uPeel * 1.9 - w * 0.5 - tile * 0.07, 0.0, 1.0);
      k = k * k * (3.0 - 2.0 * k);
      world = mix(sp, fp, k);
      world += normalize(cameraPosition - world) * sin(k * 3.14159) * 1.15;
      vK = k;
    }

    vec3 center = (uGlobe * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float facing = dot(normalize(sp - center), normalize(cameraPosition - sp));
    vFade = mix(smoothstep(0.03, 0.42, facing) * drop, 1.0, vK);
    vHide = (uFlight < 0.5 && selected && uSelHide > 0.5) ? 1.0 : 0.0;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const tileFragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform float uShadow;
  uniform float uFlight;
  uniform float uCornerFlat;
  varying vec2 vUv;
  varying vec2 vLocal;
  varying float vAspect;
  varying float vFade;
  varying float vLift;
  varying float vK;
  varying float vHide;
  varying float vDim;

  void main() {
    if (vHide > 0.5) discard;
    vec2 b = vec2(vAspect, 1.0) * 0.5;
    vec2 p = (vLocal - 0.5) * vec2(vAspect, 1.0);
    float r = mix(0.04, uCornerFlat, vK);
    vec2 q = abs(p) - b + r;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;

    if (uShadow > 0.5) {
      float s = 1.0 - smoothstep(-0.22, 0.32, d);
      gl_FragColor = vec4(uInk, s * s * 0.16 * vLift * vFade * (1.0 - vDim));
      return;
    }

    float aa = max(fwidth(d), 0.0008);
    float alpha = 1.0 - smoothstep(-aa, aa, d);
    if (uFlight < 0.5 && d > 0.0) discard;

    vec3 col = texture2D(uAtlas, vUv).rgb;
    // reflet de vernis qui balaie le visuel pendant le vol
    float band = vLocal.x * 0.8 + vLocal.y * 0.5 - (vK * 2.4 - 0.6);
    col += (1.0 - smoothstep(0.0, 0.16, abs(band))) * 0.28 * sin(vK * 3.14159);
    col += vLift * 0.04;
    col = mix(uPaper, col, vFade * (1.0 - vDim * 0.86));
    gl_FragColor = vec4(col, uFlight > 0.5 ? alpha : 1.0);
  }
`;

const sphereVertex = /* glsl */ `
  varying vec3 vN;
  varying vec3 vW;
  void main() {
    vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }
`;

const sphereFragment = /* glsl */ `
  uniform vec3 uPaper;
  uniform vec3 uSurface;
  uniform vec3 uRim;
  uniform float uScatter;
  varying vec3 vN;
  varying vec3 vW;
  void main() {
    float facing = clamp(dot(normalize(vN), normalize(cameraPosition - vW)), 0.0, 1.0);
    vec3 col = mix(uPaper, uSurface, smoothstep(0.0, 0.55, facing));
    col = mix(col, uRim, pow(1.0 - facing, 7.0) * 0.75);
    col = mix(col, uPaper, uScatter * 0.35);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/* Post-traitement : flou de mouvement directionnel (plus fort sur les bords), aberration chromatique,
   et flou radial « sortie d'écran » pendant l'envol des visuels. */
const postVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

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
    vec2 p = vUv + dir * t;
    acc += texture2D(tScene, p) * w;
    total += w;
  }
    vec4 blurred = acc / total;
    blurred.r = texture2D(tScene, vUv + caDir).r * 0.65 + blurred.r * 0.35;
    blurred.b = texture2D(tScene, vUv - caDir).b * 0.65 + blurred.b * 0.35;
    gl_FragColor = blurred;
  }
`;

const lineVertex = /* glsl */ `
  attribute float aAccent;
  varying float vFacing;
  varying float vAccent;
  void main() {
    vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
    vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vFacing = dot(normalize(w - c), normalize(cameraPosition - w));
    vAccent = aAccent;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }
`;

const lineFragment = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform float uAlpha;
  uniform float uScatter;
  varying float vFacing;
  varying float vAccent;
  void main() {
    float a = uAlpha * smoothstep(0.0, 0.35, vFacing) * (1.0 - uScatter * 0.7);
    gl_FragColor = vec4(mix(uInk, uAccent, vAccent), a * mix(1.0, 3.2, vAccent));
  }
`;

export function createGlobe(canvas, { projects, colors, reducedMotion }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  if (!renderer.capabilities.isWebGL2) return null;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  const globe = new THREE.Group();
  scene.add(globe);

  const paper = raw(colors.paper);
  const ink = raw(colors.ink);
  const accent = raw(colors.accent);

  /* ---------- Sphère + grille ---------- */

  const sphereUniforms = { uPaper: { value: paper }, uSurface: { value: raw(colors.surface) }, uRim: { value: raw(colors.rim) }, uScatter: { value: 0 } };
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(R, 128, 96),
    new THREE.ShaderMaterial({ uniforms: sphereUniforms, vertexShader: sphereVertex, fragmentShader: sphereFragment }),
  );
  globe.add(sphere);

  const linePositions = [];
  const lineAccent = [];
  const LR = R + 0.006;
  const toXYZ = (lat, lon) => {
    const phi = THREE.MathUtils.degToRad(lat);
    const lam = THREE.MathUtils.degToRad(lon);
    return [LR * Math.cos(phi) * Math.sin(lam), LR * Math.sin(phi), LR * Math.cos(phi) * Math.cos(lam)];
  };
  const segment = (a, b, isAccent) => { linePositions.push(...a, ...b); lineAccent.push(isAccent, isAccent); };
  for (let lat = -84; lat <= 84; lat += ROW_STEP / 2) {
    for (let lon = 0; lon < 360; lon += 1.5) segment(toXYZ(lat, lon), toXYZ(lat, lon + 1.5), 0);
  }
  for (let lon = 0; lon < 360; lon += 6) {
    for (let lat = -84; lat < 84; lat += 1.5) segment(toXYZ(lat, lon), toXYZ(lat + 1.5, lon), lon === 0 ? 1 : 0);
  }
  for (let lon = 0; lon < 360; lon += 1.5) segment(toXYZ(0, lon), toXYZ(0, lon + 1.5), 1);
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
  lineGeometry.setAttribute("aAccent", new THREE.Float32BufferAttribute(lineAccent, 1));
  const lineUniforms = { uInk: { value: ink }, uAccent: { value: accent }, uAlpha: { value: 0.13 }, uScatter: { value: 0 } };
  globe.add(new THREE.LineSegments(lineGeometry, new THREE.ShaderMaterial({
    uniforms: lineUniforms, vertexShader: lineVertex, fragmentShader: lineFragment, transparent: true, depthWrite: false,
  })));

  /* ---------- Atlas des visuels ---------- */

  const atlas = document.createElement("canvas");
  const rowWidth = TILE_LAYOUT.reduce((sum, t) => sum + t.w * ATLAS_ROW + ATLAS_PAD * 2, 0);
  atlas.width = THREE.MathUtils.ceilPowerOfTwo(rowWidth);
  atlas.height = THREE.MathUtils.ceilPowerOfTwo(projects.length * (ATLAS_ROW + ATLAS_PAD * 2));
  const actx = atlas.getContext("2d");
  const uvs = projects.map((project, row) => {
    let x = ATLAS_PAD;
    const y = row * (ATLAS_ROW + ATLAS_PAD * 2) + ATLAS_PAD;
    return TILE_LAYOUT.map((t, i) => {
      const w = Math.round(t.w * ATLAS_ROW);
      paintTile(actx, project.tiles[i], project, x, y, w, ATLAS_ROW, i);
      // bords dupliqués : évite les fuites de couleur entre cellules avec le mipmapping
      actx.drawImage(atlas, x, y, w, 1, x, y - ATLAS_PAD, w, ATLAS_PAD);
      actx.drawImage(atlas, x, y + ATLAS_ROW - 1, w, 1, x, y + ATLAS_ROW, w, ATLAS_PAD);
      const uv = [x / atlas.width, 1 - (y + ATLAS_ROW) / atlas.height, w / atlas.width, ATLAS_ROW / atlas.height];
      x += w + ATLAS_PAD * 2;
      return uv;
    });
  });
  const atlasTexture = new THREE.CanvasTexture(atlas);
  atlasTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  atlasTexture.minFilter = THREE.LinearMipmapLinearFilter;

  /* ---------- Grappes ---------- */

  const clusters = [];
  const slotArc = CLUSTER_W * UNIT * 1.62;
  let row = 0;
  for (let lat = -LAT_LIMIT - 6; lat <= LAT_LIMIT + 6 + 0.01; lat += ROW_STEP, row++) {
    const circumference = 2 * Math.PI * R * Math.cos(THREE.MathUtils.degToRad(lat));
    const count = Math.max(4, Math.floor(circumference / slotArc));
    for (let col = 0; col < count; col++) {
      const lon = (col + (row % 2) * 0.5) * (360 / count);
      const phi = THREE.MathUtils.degToRad(lat);
      const lam = THREE.MathUtils.degToRad(lon);
      const dir = new THREE.Vector3(Math.cos(phi) * Math.sin(lam), Math.sin(phi), Math.cos(phi) * Math.cos(lam));
      const east = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
      clusters.push({ id: clusters.length, lat, lon, dir, east, north: dir.clone().cross(east), project: (col * 3 + row * 5) % projects.length });
    }
  }

  const tileCount = clusters.length * TILE_LAYOUT.length;
  // Still curved around the sphere, without tessellating hundreds of tiny tiles unnecessarily.
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 8, 5));
  geometry.instanceCount = tileCount;
  const aCenter = new Float32Array(tileCount * 3);
  const aRect = new Float32Array(tileCount * 4);
  const aUv = new Float32Array(tileCount * 4);
  const aMeta = new Float32Array(tileCount * 4);
  const viewDir = new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(14)), Math.cos(THREE.MathUtils.degToRad(14)));
  clusters.forEach((c, ci) => {
    const delay = (Math.acos(THREE.MathUtils.clamp(c.dir.dot(viewDir), -1, 1)) / Math.PI) * 1.1 + Math.random() * 0.12;
    TILE_LAYOUT.forEach((t, ti) => {
      const i = ci * TILE_LAYOUT.length + ti;
      aCenter.set([c.dir.x, c.dir.y, c.dir.z], i * 3);
      aRect.set([(t.x + t.w / 2 - CLUSTER_W / 2) * UNIT, -(t.y + t.h / 2 - CLUSTER_H / 2) * UNIT, t.w * UNIT, t.h * UNIT], i * 4);
      aUv.set(uvs[c.project][ti], i * 4);
      aMeta.set([c.id, ti, delay, c.project], i * 4);
    });
  });
  const attr = (array, size) => new THREE.InstancedBufferAttribute(array, size);
  geometry.setAttribute("aCenter", attr(aCenter, 3));
  geometry.setAttribute("aRect", attr(aRect, 4));
  geometry.setAttribute("aUv", attr(aUv, 4));
  geometry.setAttribute("aMeta", attr(aMeta, 4));

  const zeros = () => Array.from({ length: 6 }, () => new THREE.Vector3());
  const shared = {
    uR: { value: R }, uGlobe: { value: globe.matrixWorld }, uTime: { value: 0 }, uIntro: { value: reducedMotion ? 3 : 0 },
    uHoverA: { value: new THREE.Vector2(-1, 0) }, uHoverB: { value: new THREE.Vector2(-1, 0) },
    uSel: { value: -1 }, uSelHide: { value: 0 }, uPeel: { value: 0 }, uScatter: { value: 0 }, uSpeed: { value: 0 },
    uFC: { value: zeros() }, uFR: { value: zeros() }, uFU: { value: zeros() },
    uAtlas: { value: atlasTexture }, uPaper: { value: paper }, uInk: { value: ink }, uCornerFlat: { value: 0.04 },
  };
  const tileMaterial = (extra, options = {}) => new THREE.ShaderMaterial({
    uniforms: { ...shared, uFlight: { value: 0 }, uShadow: { value: 0 }, ...extra },
    vertexShader: tileVertex,
    fragmentShader: tileFragment,
    ...options,
  });

  const shadows = new THREE.Mesh(geometry, tileMaterial({ uShadow: { value: 1 } }, { transparent: true, depthWrite: false }));
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  const tiles = new THREE.Mesh(geometry, tileMaterial({}));
  tiles.frustumCulled = false;
  tiles.renderOrder = 2;

  const flightGeometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 20, 14));
  flightGeometry.instanceCount = TILE_LAYOUT.length;
  ["aCenter", "aRect", "aUv", "aMeta"].forEach((name) => {
    const source = geometry.getAttribute(name);
    flightGeometry.setAttribute(name, attr(new Float32Array(source.itemSize * TILE_LAYOUT.length), source.itemSize));
  });
  const flight = new THREE.Mesh(flightGeometry, tileMaterial({ uFlight: { value: 1 } }, { transparent: true, depthTest: false, depthWrite: false }));
  flight.frustumCulled = false;
  flight.renderOrder = 10;
  flight.visible = false;
  scene.add(shadows, tiles, flight);

  /* ---------- Post-traitement (actif seulement en mouvement) ---------- */

  // During a fast drag, motion blur hides MSAA edges; resolving a multisampled
  // full-screen target each frame costs more than the scene itself on older GPUs.
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  const postUniforms = { tScene: { value: target.texture }, uVel: { value: new THREE.Vector2() }, uZoom: { value: 0 }, uAspect: { value: 1 } };
  const postScene = new THREE.Scene();
  const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: postUniforms, vertexShader: postVertex, fragmentShader: postFragment, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  }));
  postQuad.frustumCulled = false;
  postScene.add(postQuad);
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function draw() {
    const moving = postUniforms.uVel.value.lengthSq() > 2e-7 || postUniforms.uZoom.value > 0.002;
    if (!moving) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
  }

  /* ---------- Caméra et cadrage ---------- */

  const focus = new THREE.Vector3();
  let focusLat = 14;
  let viewport = { w: 1, h: 1 };
  let pixelRatio = 1;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    viewport = { w, h };
    const native = Math.min(window.devicePixelRatio || 1, 2);
    // Keep full detail at common sizes, but avoid huge 4K/Retina framebuffers.
    pixelRatio = Math.min(native, Math.sqrt(3200000 / (w * h)));
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    target.setSize(Math.round(w * pixelRatio), Math.round(h * pixelRatio));
    postUniforms.uAspect.value = w / h;
    camera.aspect = w / h;
    // en portrait, on recule pour garder plusieurs grappes à l'écran
    camera.fov = w / h < 0.8 ? 52 : w / h < 1.2 ? 44 : 36;
    const dist = CAM_DIST + (w / h < 0.8 ? 1.2 : 0);
    camera.position.set(0, 0, dist);
    camera.lookAt(0, dist * Math.tan(CAM_PITCH), 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // point de la sphère visé par l'axe de la caméra
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const o = camera.position;
    const b = o.dot(d);
    const t = -b - Math.sqrt(Math.max(0, b * b - (o.lengthSq() - R * R)));
    focus.copy(o).addScaledVector(d, t).normalize();
    focusLat = THREE.MathUtils.radToDeg(Math.asin(focus.y));
  }

  /* ---------- Rotation : lacet / tangage avec inertie ---------- */

  // yaw/pitch : rotation affichée ; ty/tp : cible (souris, inertie) vers laquelle la vue glisse en douceur.
  const view = { yaw: reducedMotion ? 0 : -0.55, pitch: reducedMotion ? 0 : 0.42, ty: 0, tp: 0, vy: 0, vp: 0 };
  view.ty = view.yaw;
  view.tp = view.pitch;
  let tween = null;
  const motion = { yaw: view.yaw, pitch: view.pitch, vx: 0, vy: 0, speed: 0 };
  let onSpeed = () => {};

  function stopTween() {
    if (!tween) return;
    const done = tween.resolve;
    tween = null;
    done();
  }
  const qx = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const pitchRange = () => [THREE.MathUtils.degToRad(-LAT_LIMIT - focusLat), THREE.MathUtils.degToRad(LAT_LIMIT - focusLat)];

  function applyView() {
    qx.setFromAxisAngle(X, view.pitch);
    qy.setFromAxisAngle(Y, view.yaw);
    globe.quaternion.copy(qx).multiply(qy);
    globe.updateMatrixWorld(true);
  }

  function animateView(yaw, pitch, duration, ease = easeInOut) {
    const from = { yaw: view.yaw, pitch: view.pitch };
    let dy = yaw - from.yaw;
    dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
    view.vy = view.vp = 0;
    stopTween();
    return new Promise((resolve) => {
      tween = { t0: performance.now(), duration: reducedMotion ? 1 : duration, from, dy, dp: pitch - from.pitch, ease, resolve };
    });
  }

  function clusterView(c) {
    const lat = THREE.MathUtils.radToDeg(Math.asin(c.dir.y));
    const lon = Math.atan2(c.dir.x, c.dir.z);
    const [lo, hi] = pitchRange();
    return { yaw: -lon, pitch: THREE.MathUtils.clamp(THREE.MathUtils.degToRad(lat - focusLat), lo, hi) };
  }

  /* ---------- Sélection à la souris ---------- */

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const inverse = new THREE.Quaternion();
  const hit = new THREE.Vector3();

  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction } = raycaster.ray;
    const hr = R + 0.15;
    const b = origin.dot(direction);
    const disc = b * b - (origin.lengthSq() - hr * hr);
    if (disc < 0) return null;
    hit.copy(origin).addScaledVector(direction, -b - Math.sqrt(disc));
    inverse.copy(globe.quaternion).invert();
    hit.applyQuaternion(inverse).normalize();
    let best = null;
    for (const c of clusters) {
      const dc = hit.dot(c.dir);
      if (dc < 0.96) continue;
      const x = (R * hit.dot(c.east)) / dc;
      const y = (R * hit.dot(c.north)) / dc;
      if (Math.abs(x) < (CLUSTER_W * UNIT) / 2 * 1.04 && Math.abs(y) < (CLUSTER_H * UNIT) / 2 * 1.06) best = c;
    }
    return best;
  }

  /* ---------- Survol ---------- */

  const hover = { current: null, a: 0, prev: null, b: 0 };
  function setHover(cluster) {
    if (cluster === hover.current) return;
    if (hover.current) { hover.prev = hover.current; hover.b = hover.a; }
    hover.current = cluster;
    hover.a = 0;
  }

  /* ---------- Vol des visuels ---------- */

  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const forward = new THREE.Vector3();

  function setFlightTargets(rects) {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    forward.setFromMatrixColumn(camera.matrixWorld, 2).normalize().negate();
    const halfH = FLIGHT_DEPTH * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const k = (2 * halfH) / viewport.h;
    const canvasRect = canvas.getBoundingClientRect();
    rects.forEach((r, i) => {
      const cx = r.left + r.width / 2 - canvasRect.left - viewport.w / 2;
      const cy = r.top + r.height / 2 - canvasRect.top - viewport.h / 2;
      shared.uFC.value[i].copy(camera.position).addScaledVector(forward, FLIGHT_DEPTH).addScaledVector(right, cx * k).addScaledVector(up, -cy * k);
      shared.uFR.value[i].copy(right).multiplyScalar((r.width / 2) * k);
      shared.uFU.value[i].copy(up).multiplyScalar((r.height / 2) * k);
    });
    shared.uCornerFlat.value = rects[0] ? Math.min(0.2, 10 / rects[0].height) : 0.04;
  }

  function loadFlight(cluster) {
    ["aCenter", "aRect", "aUv", "aMeta"].forEach((name) => {
      const source = geometry.getAttribute(name);
      const target = flightGeometry.getAttribute(name);
      const n = source.itemSize;
      target.array.set(source.array.subarray(cluster.id * 6 * n, (cluster.id + 1) * 6 * n));
      target.needsUpdate = true;
    });
  }

  const tweens = [];
  function animate(uniform, to, duration, ease = easeInOut) {
    const from = uniform.value;
    return new Promise((resolve) => {
      if (reducedMotion || duration <= 0) { uniform.value = to; resolve(); return; }
      tweens.push({ uniform, from, to, t0: performance.now(), duration, ease, resolve });
    });
  }

  let selected = null;

  async function open(cluster, rects) {
    selected = cluster;
    setHover(null);
    loadFlight(cluster);
    shared.uSel.value = cluster.id;
    shared.uSelHide.value = 1;
    shared.uPeel.value = 0;
    flight.visible = true;
    setFlightTargets(rects);
    await Promise.all([
      animate(shared.uPeel, 1, 1500),
      animate(shared.uScatter, 1, 1100, easeOut),
    ]);
  }

  async function close(rects) {
    if (!selected) return;
    resume();
    setFlightTargets(rects);
    flight.visible = true;
    shared.uPeel.value = 1;
    shared.uScatter.value = 1;
    shared.uSelHide.value = 1;
    await Promise.all([
      animate(shared.uPeel, 0, 1300),
      animate(shared.uScatter, 0, 1300, easeOut),
    ]);
    flight.visible = false;
    shared.uSelHide.value = 0;
    shared.uSel.value = -1;
    selected = null;
  }

  function hideFlight() {
    flight.visible = false;
  }

  /* ---------- Boucle ---------- */

  let frame = 0;
  let running = false;
  let last = performance.now();
  let idleSince = performance.now();
  let introStart = null;
  let onFrame = () => {};
  const dragging = { active: false };
  const local = new THREE.Vector3();

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const dt = Math.max(.001, Math.min((now - last) / 1000, 1 / 20));
    last = now;
    shared.uTime.value = now / 1000;

    if (introStart !== null) {
      const t = Math.min((now - introStart) / 2600, 1);
      shared.uIntro.value = t * 1.7;
      if (t >= 1) introStart = null;
    }

    if (tween) {
      const t = Math.min((now - tween.t0) / tween.duration, 1);
      const e = tween.ease(t);
      view.yaw = view.ty = tween.from.yaw + tween.dy * e;
      view.pitch = view.tp = tween.from.pitch + tween.dp * e;
      if (t >= 1) stopTween();
    } else {
      if (!dragging.active) {
        view.ty += view.vy * dt;
        view.tp += view.vp * dt;
        const decay = Math.exp(-dt * 2.6);
        view.vy *= decay;
        view.vp *= decay;
        const [lo, hi] = pitchRange();
        const clamped = THREE.MathUtils.clamp(view.tp, lo, hi);
        if (clamped !== view.tp) { view.tp += (clamped - view.tp) * Math.min(1, dt * 7); view.vp *= Math.exp(-dt * 14); }
        // rotation automatique lente (~1°/s) : coupée uniquement pendant un glisser du globe
        if (!reducedMotion && !selected && now - idleSince > 1600) view.ty += dt * 0.022;
      }
      // lissage exponentiel indépendant du framerate : la vue « glisse » derrière la souris
      const follow = reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
      view.yaw += (view.ty - view.yaw) * follow;
      view.pitch += (view.tp - view.pitch) * follow;
    }
    applyView();

    // vitesse écran (px/s) → flou de mouvement, aberration, soulèvement des visuels
    const kpx = 0.00105 * (camera.fov / 36);
    const vx = (view.yaw - motion.yaw) / dt / kpx;
    const vyScreen = (view.pitch - motion.pitch) / dt / kpx;
    motion.yaw = view.yaw;
    motion.pitch = view.pitch;
    const smooth = 1 - Math.exp(-dt * 14);
    motion.vx += (vx - motion.vx) * smooth;
    motion.vy += (vyScreen - motion.vy) * smooth;
    const pxPerSec = Math.hypot(motion.vx, motion.vy);
    motion.speed += (Math.min(1, pxPerSec / 2600) - motion.speed) * (1 - Math.exp(-dt * 6));
    shared.uSpeed.value = reducedMotion ? 0 : motion.speed;
    const shutter = reducedMotion ? 0 : 1 / 42;
    postUniforms.uVel.value.set((motion.vx * shutter) / viewport.w, (-motion.vy * shutter) / viewport.h).clampLength(0, 0.07);
    postUniforms.uZoom.value = flight.visible && !reducedMotion ? Math.sin(shared.uPeel.value * Math.PI) : 0;
    onSpeed(motion.speed);

    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const t = Math.min((now - tw.t0) / tw.duration, 1);
      tw.uniform.value = tw.from + (tw.to - tw.from) * tw.ease(t);
      if (t >= 1) { tweens.splice(i, 1); tw.resolve(); }
    }
    sphereUniforms.uScatter.value = lineUniforms.uScatter.value = shared.uScatter.value;

    hover.a = Math.min(1, hover.a + dt * 2.4);
    hover.b = Math.max(0, hover.b - dt * 2.2);
    shared.uHoverA.value.set(hover.current ? hover.current.id : -1, hover.a);
    shared.uHoverB.value.set(hover.prev ? hover.prev.id : -1, hover.b);

    draw();

    onFrame();
  }

  function resume() {
    if (running) return;
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function pause() {
    running = false;
    cancelAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", () => (document.hidden ? cancelAnimationFrame(frame) : running && (last = performance.now(), frame = requestAnimationFrame(tick))));
  window.addEventListener("resize", () => { resize(); if (!running) draw(); });
  resize();
  applyView();

  return {
    clusters,
    pick,
    setHover,
    open,
    close,
    hideFlight,
    pause,
    resume,
    dragging,
    view,
    set onFrame(fn) { onFrame = fn; },
    set onSpeed(fn) { onSpeed = fn; },
    get selected() { return selected; },
    // Change de projet sous un voile : la grappe sélectionnée et la vue sautent directement sur la nouvelle.
    select(cluster) {
      stopTween();
      selected = cluster;
      loadFlight(cluster);
      shared.uSel.value = cluster.id;
      shared.uSelHide.value = 1;
      shared.uScatter.value = 1;
      const v = clusterView(cluster);
      view.yaw = view.ty = motion.yaw = v.yaw;
      view.pitch = view.tp = motion.pitch = v.pitch;
      view.vy = view.vp = motion.vx = motion.vy = 0;
      applyView();
    },
    intro() {
      resume();
      if (reducedMotion) return Promise.resolve();
      introStart = performance.now();
      return animateView(0, 0, 2900, easeOut);
    },
    drag(dx, dy) {
      stopTween();
      view.vy = view.vp = 0;
      const k = 0.00105 * (camera.fov / 36);
      const [lo, hi] = pitchRange();
      // élastique au-delà des limites : la résistance augmente avec le dépassement
      const over = Math.max(0, lo - view.tp, view.tp - hi);
      view.ty += dx * k;
      view.tp += dy * k / (1 + over * 9);
      idleSince = performance.now();
    },
    fling(vx, vy) {
      if (reducedMotion) return;
      const k = 0.00105 * (camera.fov / 36);
      view.vy = THREE.MathUtils.clamp(vx * k, -3, 3);
      view.vp = THREE.MathUtils.clamp(vy * k, -2, 2);
      idleSince = performance.now();
    },
    nudge(dyaw, dpitch) {
      stopTween();
      view.vy = THREE.MathUtils.clamp(view.vy + dyaw, -3, 3);
      view.vp = THREE.MathUtils.clamp(view.vp + dpitch, -2, 2);
      idleSince = performance.now();
    },
    touch() { idleSince = performance.now(); },
    focusCluster(cluster, duration = 1100) {
      const target = clusterView(cluster);
      idleSince = performance.now();
      return animateView(target.yaw, target.pitch, duration);
    },
    nearest(projectIndex) {
      local.copy(focus).applyQuaternion(inverse.copy(globe.quaternion).invert());
      let best = null;
      let score = -2;
      for (const c of clusters) {
        if (c.project !== projectIndex) continue;
        const s = c.dir.dot(local);
        if (s > score) { score = s; best = c; }
      }
      return best;
    },
  };
}
