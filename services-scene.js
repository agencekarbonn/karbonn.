/*
 * Page Services : contour de fumée bleue (même simulation de fluide GPU que le CTA « Discutons »,
 * cta-wave.js) rappelée en permanence vers les bords de l'écran, bulles de conversation en verre
 * liquide (réfraction, dispersion, fumée prise dans le verre, traînée quand elles bougent), puis
 * le post-traitement du globe des études de cas : flou directionnel et aberration chromatique.
 */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.min.js";

export const MAX_BUBBLES = 16;
const SIM_HEIGHT = 96;
const PRESSURE_ITERATIONS = 16;

const simVertex = /* glsl */ `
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

// Distance au bord de l'écran, en hauteurs d'écran.
const edgeFn = /* glsl */ `
  float edgeDist(vec2 uv, float aspect) {
    return min(min(uv.x, 1.0 - uv.x) * aspect, min(uv.y, 1.0 - uv.y));
  }
`;

const sim = {
  splat: `${head}
    uniform sampler2D uTarget;
    uniform float aspect, radius;
    uniform vec3 color;
    uniform vec2 point;
    void main() {
      vec2 p = vUv - point;
      p.x *= aspect;
      gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + exp(-dot(p, p) / radius) * color, 1.0);
    }`,
  // Turbulence et courant le long des bords ; le centre (la conversation) reste calme.
  force: `${head}${edgeFn}
    uniform sampler2D uVelocity;
    uniform float dt, amp, time, aspect;
    void main() {
      vec2 p = vUv * vec2(aspect, 1.0);
      float w = 1.0 - smoothstep(0.0, 0.42, edgeDist(vUv, aspect));
      vec2 f = vec2(
        sin(p.y * 6.0 + time * 0.22) + 0.5 * sin(p.y * 13.0 - time * 0.35 + p.x * 3.0),
        cos(p.x * 5.0 - time * 0.2) + 0.5 * cos(p.x * 11.0 + time * 0.3 - p.y * 4.0)
      );
      vec2 c = vUv - 0.5;
      vec2 swirl = vec2(-c.y, c.x * aspect);
      gl_FragColor = vec4(texture2D(uVelocity, vUv).xy + (f + swirl * 0.35) * amp * w * dt, 0.0, 1.0);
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
  // L'encre ne s'évapore pas sur les bords : elle est rappelée vers un cadre irrégulier qui ondule.
  form: `${head}${edgeFn}
    uniform sampler2D uDye;
    uniform float rate, time, aspect, edge, intro;
    void main() {
      vec2 p = vUv * vec2(aspect, 1.0);
      float n = 0.5 + 0.25 * sin(p.x * 4.1 + time * 0.08) + 0.25 * sin(p.y * 5.3 - time * 0.06 + p.x * 1.7);
      float n2 = 0.5 + 0.5 * sin(p.x * 9.0 + p.y * 7.0 + time * 0.12);
      float width = edge * (0.45 + 0.9 * n) * (0.85 + 0.3 * n2) * intro;
      float target = pow(clamp(1.0 - edgeDist(vUv, aspect) / (width + 0.001), 0.0, 1.0), 1.6);
      float d = texture2D(uDye, vUv).r;
      // Les filaments qui s'aventurent vers le centre se résorbent plus lentement que le cadre ne se reforme.
      float r = d > target ? rate * 0.55 : rate;
      gl_FragColor = vec4(vec3(d + (target - d) * r), 1.0);
    }`,
  display: `${head}
    uniform sampler2D uDye;
    uniform vec3 uPaper, uInk, uSoft;
    uniform vec2 uRes;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float d = texture2D(uDye, vUv).r;
      // Deux bleus : volutes bleu pâle (#CDF2FF) autour d'un cœur bleu profond (#0C04FF).
      float halo = smoothstep(0.02, 0.28, d);
      float m = smoothstep(0.3, 0.85, d);
      vec3 col = mix(uPaper, uSoft, halo);
      col = mix(col, uInk, m);
      col += (hash(vUv * uRes) - 0.5) * 0.05 * halo * (1.0 - m);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const screenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Bulles en verre liquide, calculées en distance signée (px du canvas, origine en bas à gauche).
const glassFragment = /* glsl */ `
  #define MAX ${MAX_BUBBLES}
  uniform sampler2D tSmoke;
  uniform vec2 uRes;
  uniform float uDpr, time;
  uniform int uCount;
  uniform vec4 uRect[MAX];   // centre x, y, demi-largeur, demi-hauteur
  uniform vec4 uData[MAX];   // traînée x, y (px), opacité, type (0 assistant, 1 visiteur, 2 saisie, 3 écrit…, 4 estimation)
  uniform vec4 uExtra[MAX];  // rayon, graine, focus, -
  uniform vec3 uPaper, uInk, uSoft;
  varying vec2 vUv;

  float sdBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  float bubble(int i, vec2 p) {
    vec4 R = uRect[i];
    vec2 v = uData[i].xy;
    float r = min(uExtra[i].x, min(R.z, R.w));
    vec2 q = p - R.xy;
    float d = sdBox(q, R.zw, r);
    // Traînée : la forme s'étire derrière elle quand elle bouge, comme une goutte.
    float k = max(10.0 * uDpr, r * 0.8);
    d = smin(d, sdBox(q + v * 0.5, R.zw * 0.9, r * 0.9), k);
    d = smin(d, sdBox(q + v, R.zw * 0.72, r * 0.72), k);
    // Surface vivante : très légère ondulation au repos, plus marquée en mouvement.
    float wob = (0.9 + min(length(v), 160.0 * uDpr) * 0.05) * uDpr;
    float s = uExtra[i].y;
    d += sin(q.x * 0.04 / uDpr + time * 1.6 + s) * sin(q.y * 0.055 / uDpr - time * 1.2 + s * 1.7) * wob;
    return d;
  }

  void main() {
    vec2 p = gl_FragCoord.xy;
    vec3 base = texture2D(tSmoke, vUv).rgb;
    float best = 1e5;
    int idx = -1;
    for (int i = 0; i < MAX; i++) {
      if (i >= uCount) break;
      vec4 R = uRect[i];
      vec2 v = uData[i].xy;
      vec2 b = abs(p - R.xy + v * 0.5) - R.zw - abs(v) * 0.5;
      if (max(b.x, b.y) > 70.0 * uDpr) continue;
      float d = bubble(i, p);
      if (d < best) { best = d; idx = i; }
    }
    if (idx < 0) { gl_FragColor = vec4(base, 1.0); return; }

    vec4 R = uRect[idx];
    vec4 D = uData[idx];
    vec4 E = uExtra[idx];
    float type = D.w;
    float alpha = D.z;
    float aa = 1.1 * uDpr;

    // Halo bleu pâle autour du verre.
    float outside = max(best, 0.0);
    vec3 col0 = mix(base, uSoft, exp(-outside / (16.0 * uDpr)) * alpha * (type > 0.5 && type < 1.5 ? 0.42 : 0.3));
    if (best > aa * 2.0 + length(D.xy) * 0.12) { gl_FragColor = vec4(col0, 1.0); return; }

    float gx = bubble(idx, p + vec2(1.0, 0.0)) - best;
    float gy = bubble(idx, p + vec2(0.0, 1.0)) - best;
    vec2 n = normalize(vec2(gx, gy) + 1e-5);
    float r = max(min(E.x, min(R.z, R.w)), 1.0);
    float h = clamp(-best / min(r, 30.0 * uDpr), 0.0, 1.0);
    float bevel = 1.0 - h;

    // Réfraction : le bord du verre courbe la fumée et le papier, avec dispersion des couleurs.
    vec2 off = n * pow(bevel, 2.2) * 30.0 * uDpr / uRes;
    vec3 refr = vec3(
      texture2D(tSmoke, vUv + off * 1.25).r,
      texture2D(tSmoke, vUv + off).g,
      texture2D(tSmoke, vUv + off * 0.75).b
    );

    // Fumée prisonnière du verre, qui dérive lentement.
    vec2 local = (p - R.xy) / uDpr;
    float smoke = fbm(local * 0.012 + vec2(time * 0.07, -time * 0.11) + E.y);
    float wisp = smoothstep(0.42, 0.85, smoke);
    vec3 col;
    if (type > 0.5 && type < 1.5) {
      col = mix(refr, uInk, 0.88);
      col = mix(col, mix(uInk, uSoft, 0.5), wisp * (0.22 + 0.5 * bevel));
    } else if (type > 1.5 && type < 2.5) {
      col = mix(refr, vec3(1.0), 0.66);
      col = mix(col, uSoft, wisp * (0.15 + 0.45 * bevel) * (1.0 + E.z));
    } else {
      float milk = type > 3.5 ? 0.88 : 0.82;
      col = mix(refr, vec3(1.0), milk);
      float s = wisp * (0.16 + 0.55 * bevel) * (type > 2.5 && type < 3.5 ? 1.8 : 1.0);
      col = mix(col, uSoft, s);
      col = mix(col, uInk, s * bevel * 0.18);
    }

    // Arête lumineuse en haut à gauche, ombre fine en bas à droite.
    float spec = pow(max(dot(n, normalize(vec2(-0.55, 0.85))), 0.0), 2.0) * pow(bevel, 6.0);
    float dark = pow(max(dot(n, normalize(vec2(0.55, -0.85))), 0.0), 2.0) * pow(bevel, 8.0);
    col += spec * 0.6;
    col = mix(col, uInk, dark * 0.2 + E.z * pow(bevel, 12.0) * 0.6);

    // Bord : aberration chromatique quand la bulle bouge.
    vec2 ca = D.xy * 0.07 + n * 0.6 * uDpr;
    vec3 cover = vec3(
      smoothstep(aa, -aa, bubble(idx, p + ca)),
      smoothstep(aa, -aa, best),
      smoothstep(aa, -aa, bubble(idx, p - ca))
    ) * alpha;
    gl_FragColor = vec4(mix(col0, col, cover), 1.0);
  }
`;

// Même passe que cases-globe.js : flou directionnel renforcé sur les bords + aberration chromatique.
const postFragment = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uVel;
  uniform float uZoom, uAspect;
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

export function createChatScene(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.autoClear = false;
  const css = getComputedStyle(document.documentElement);
  const color = (name, fallback) => new THREE.Color().setStyle(css.getPropertyValue(name).trim() || fallback, THREE.LinearSRGBColorSpace);
  const palette = { uPaper: color("--paper", "#f7f6f2"), uInk: color("--accent", "#0C04FF"), uSoft: color("--accent-soft", "#CDF2FF") };
  const paletteUniforms = () => Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, { value: v }]));

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  scene.add(quad);

  const materials = Object.fromEntries(Object.entries(sim).map(([name, fragmentShader]) => [name, new THREE.ShaderMaterial({
    vertexShader: simVertex,
    fragmentShader,
    uniforms: {
      texelSize: { value: new THREE.Vector2() }, velTexel: { value: new THREE.Vector2() },
      uTarget: { value: null }, uVelocity: { value: null }, uSource: { value: null }, uCurl: { value: null },
      uTexture: { value: null }, uPressure: { value: null }, uDivergence: { value: null }, uDye: { value: null },
      aspect: { value: 1 }, color: { value: new THREE.Vector3() }, point: { value: new THREE.Vector2() }, radius: { value: 0.01 },
      dt: { value: 0.016 }, dissipation: { value: 1 }, curl: { value: 20 }, value: { value: 0.8 },
      amp: { value: 0 }, time: { value: 0 }, rate: { value: 0 }, edge: { value: 0.13 }, intro: { value: 0 },
      uRes: { value: new THREE.Vector2() }, ...paletteUniforms(),
    },
    depthTest: false,
    depthWrite: false,
  })]));

  const glassUniforms = {
    tSmoke: { value: null }, uRes: { value: new THREE.Vector2() }, uDpr: { value: 1 }, time: { value: 0 }, uCount: { value: 0 },
    uRect: { value: Array.from({ length: MAX_BUBBLES }, () => new THREE.Vector4()) },
    uData: { value: Array.from({ length: MAX_BUBBLES }, () => new THREE.Vector4()) },
    uExtra: { value: Array.from({ length: MAX_BUBBLES }, () => new THREE.Vector4()) },
    ...paletteUniforms(),
  };
  const glassMaterial = new THREE.ShaderMaterial({ vertexShader: screenVertex, fragmentShader: glassFragment, uniforms: glassUniforms, depthTest: false, depthWrite: false });
  const postUniforms = { tScene: { value: null }, uVel: { value: new THREE.Vector2() }, uZoom: { value: 0 }, uAspect: { value: 1 } };
  const postMaterial = new THREE.ShaderMaterial({ vertexShader: screenVertex, fragmentShader: postFragment, uniforms: postUniforms, depthTest: false, depthWrite: false });

  const target = (w, h, type = THREE.HalfFloatType) => new THREE.WebGLRenderTarget(w, h, {
    type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
  });
  const double = (w, h) => ({ read: target(w, h), write: target(w, h), swap() { [this.read, this.write] = [this.write, this.read]; } });

  let fbos = null;
  let smokeTarget = null;
  let glassTarget = null;
  const simSize = new THREE.Vector2();
  const dyeSize = new THREE.Vector2();
  let aspect = 1;
  let dpr = 1;
  let width = 0;
  let height = 0;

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
    width = innerWidth;
    height = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    aspect = width / height;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    if (fbos) Object.values(fbos).forEach((f) => (f.read ? [f.read, f.write] : [f]).forEach((t) => t.dispose()));
    smokeTarget?.dispose();
    glassTarget?.dispose();
    const dyeHeight = Math.min(540, Math.round(height * dpr * 0.5));
    simSize.set(Math.max(16, Math.round(SIM_HEIGHT * aspect)), SIM_HEIGHT);
    dyeSize.set(Math.max(32, Math.round(dyeHeight * aspect)), dyeHeight);
    fbos = {
      velocity: double(simSize.x, simSize.y),
      pressure: double(simSize.x, simSize.y),
      dye: double(dyeSize.x, dyeSize.y),
      divergence: target(simSize.x, simSize.y),
      curl: target(simSize.x, simSize.y),
    };
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    smokeTarget = target(pw, ph, THREE.UnsignedByteType);
    glassTarget = target(pw, ph, THREE.UnsignedByteType);
    glassUniforms.tSmoke.value = smokeTarget.texture;
    glassUniforms.uRes.value.set(pw, ph);
    glassUniforms.uDpr.value = dpr;
    postUniforms.tScene.value = glassTarget.texture;
    postUniforms.uAspect.value = aspect;
    materials.display.uniforms.uRes.value.set(pw, ph);
    // Bord de fumée plus fin sur les écrans étroits, pour laisser la place aux bulles.
    materials.form.uniforms.edge.value = aspect < 0.8 ? 0.055 : 0.11;
    renderer.setClearColor(0x000000, 1);
    for (const f of [fbos.velocity, fbos.pressure, fbos.dye]) {
      for (const t of [f.read, f.write]) { renderer.setRenderTarget(t); renderer.clear(); }
    }
  }
  resize();

  const simTexel = () => new THREE.Vector2(1 / simSize.x, 1 / simSize.y);
  const dyeTexel = () => new THREE.Vector2(1 / dyeSize.x, 1 / dyeSize.y);

  // Injection en coordonnées CSS (px, origine en haut à gauche) ; vitesse en px/s.
  function splat(x, y, vx, vy, amount = 0, radius = 0.006) {
    const point = new THREE.Vector2(x / width, 1 - y / height);
    const force = new THREE.Vector3((vx * simSize.x) / width, (-vy * simSize.y) / height, 0);
    pass("splat", fbos.velocity.write, { texelSize: simTexel(), uTarget: fbos.velocity.read.texture, aspect, point, color: force, radius });
    fbos.velocity.swap();
    if (!amount) return;
    pass("splat", fbos.dye.write, { texelSize: dyeTexel(), uTarget: fbos.dye.read.texture, aspect, point, color: new THREE.Vector3(amount, 0, 0), radius });
    fbos.dye.swap();
  }

  let lastTime = 0;
  let lastPointer = null;

  /*
   * state : time (s), intro (0→1), amp (agitation des bords), pointer { x, y, inside } en px CSS,
   * bubbles [{ x, y, w, h, vx, vy, alpha, type, radius, seed, focus }] en px CSS, vel { x, y }, zoom.
   */
  function render(state) {
    const dt = Math.min(Math.max(state.time - lastTime, 1 / 120), 1 / 30);
    lastTime = state.time;
    const st = simTexel();

    pass("force", fbos.velocity.write, { texelSize: st, uVelocity: fbos.velocity.read.texture, dt, aspect, time: state.time, amp: state.amp });
    fbos.velocity.swap();

    // Pointeur : agite légèrement la fumée, sans en déposer.
    const p = state.pointer;
    if (p.inside && lastPointer?.inside) {
      const vx = Math.max(-900, Math.min(900, ((p.x - lastPointer.x) / dt) * 0.12));
      const vy = Math.max(-900, Math.min(900, ((p.y - lastPointer.y) / dt) * 0.12));
      if (Math.abs(vx) + Math.abs(vy) > 10) splat(p.x, p.y, vx, vy, 0, 0.003);
    }
    lastPointer = { ...p };

    pass("curl", fbos.curl, { texelSize: st, uVelocity: fbos.velocity.read.texture });
    pass("vorticity", fbos.velocity.write, { texelSize: st, uVelocity: fbos.velocity.read.texture, uCurl: fbos.curl.texture, curl: 7 + state.amp * 0.03, dt });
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
    pass("advect", fbos.velocity.write, { texelSize: st, velTexel: st, uVelocity: fbos.velocity.read.texture, uSource: fbos.velocity.read.texture, dt, dissipation: 1.8 });
    fbos.velocity.swap();
    pass("advect", fbos.dye.write, { texelSize: dyeTexel(), velTexel: st, uVelocity: fbos.velocity.read.texture, uSource: fbos.dye.read.texture, dt, dissipation: 0.04 });
    fbos.dye.swap();
    pass("form", fbos.dye.write, {
      texelSize: dyeTexel(), uDye: fbos.dye.read.texture, aspect, time: state.time, intro: state.intro,
      rate: 1 - Math.exp(-dt * 1.1),
    });
    fbos.dye.swap();
    pass("display", smokeTarget, { texelSize: dyeTexel(), uDye: fbos.dye.read.texture });

    // Bulles : coordonnées converties en pixels du canvas, axe vertical inversé.
    const list = state.bubbles.slice(0, MAX_BUBBLES);
    list.forEach((b, i) => {
      glassUniforms.uRect.value[i].set((b.x + b.w / 2) * dpr, (height - b.y - b.h / 2) * dpr, (b.w / 2) * dpr, (b.h / 2) * dpr);
      glassUniforms.uData.value[i].set(b.vx * dpr, -b.vy * dpr, b.alpha, b.type);
      glassUniforms.uExtra.value[i].set(b.radius * dpr, b.seed, b.focus ?? 0, 0);
    });
    glassUniforms.uCount.value = list.length;
    glassUniforms.time.value = state.time;
    quad.material = glassMaterial;
    renderer.setRenderTarget(glassTarget);
    renderer.render(scene, camera);

    postUniforms.uVel.value.set(state.vel.x, state.vel.y).clampLength(0, 0.08);
    postUniforms.uZoom.value = state.zoom;
    quad.material = postMaterial;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }

  return { render, resize, splat };
}
