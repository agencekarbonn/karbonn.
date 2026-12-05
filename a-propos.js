/* Page À propos : écran bloqué, le défilement fait avancer une timeline de chapitres. */

import { ABOUT_I18N, TEAM } from "./a-propos-i18n.js";

for (const [code, strings] of Object.entries(ABOUT_I18N)) Object.assign(I18N[code], strings);

const html = document.documentElement;
const root = document.querySelector(".ab");
const canvas = root.querySelector(".ab__canvas");
const chapters = [...root.querySelectorAll(".ab-ch")];
const railButtons = [...root.querySelectorAll("[data-go]")];
const STOPS = chapters.length;

const t = (key) => I18N[currentLang]?.[key] ?? I18N.fr[key] ?? key;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ---------- Contenu ---------- */

root.querySelectorAll("[data-team]").forEach((el) => {
  const member = TEAM[el.dataset.team];
  const name = el.querySelector(".ab-name");
  name.textContent = member.name;
  el.querySelector(".ab-role").dataset.i18n = member.role;
});
applyLang(currentLang);

/* ---------- Repli sans animation : chapitres empilés, défilement natif ---------- */

function goStatic() {
  html.classList.add("ab-static");
  chapters.forEach((ch) => { ch.inert = false; ch.style.cssText = ""; ch.classList.add("is-active"); });
}

/* ---------- Scène ---------- */

// Photos de l'équipe : une photo qui ne charge pas laisse place au visuel généré.
const photos = new Map();
const loadPhotos = () => Promise.all(TEAM.filter((m) => m.photo).map((m) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => { photos.set(m.photo, img); resolve(); };
  img.onerror = resolve;
  img.src = m.photo;
})));

const specs = () => [
  { type: "text", lines: [t("hero1"), t("hero2"), t("hero3")], box: "hero" },
  ...["abV1", "abV2", "abV3", "abV4"].map((key) => ({ type: "text", lines: [t(key)], box: "value" })),
  ...TEAM.map((member) => ({ type: "portrait", seed: member.seed, variant: member.variant, image: photos.get(member.photo) })),
  { type: "text", lines: ["?"], box: "question" },
];

async function start() {
  if (reducedMotion.matches) return goStatic();
  let api;
  try {
    const module = await import("./a-propos-scene.js");
    await Promise.race([
      Promise.all([document.fonts?.load('800 200px "Excon"'), loadPhotos()]),
      new Promise((r) => setTimeout(r, 2500)),
    ]).catch(() => {});
    const scene = module.createAboutScene(canvas);
    api = { scene, build: () => scene.build(specs()) };
  } catch {
    return goStatic();
  }
  run(api);
}

function run({ scene, build }) {
  build();
  let target = 0;
  let current = 0;
  let previous = 0;
  let velocity = 0;
  let active = -1;
  let last = performance.now();
  let introStart = null;
  let frame = 0;
  const pointer = { x: 0, y: 0, inside: false };

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { scene.resize(); build(); }, 180);
  });
  document.addEventListener("langchange", build);

  function setActive(index) {
    active = index;
    chapters.forEach((ch, i) => {
      ch.classList.toggle("is-active", i === index);
      ch.inert = i !== index;
    });
    const group = railButtons.findLastIndex((b) => Number(b.dataset.go) <= index);
    railButtons.forEach((b, i) => {
      b.classList.toggle("is-active", i === group);
      b.setAttribute("aria-current", i === group ? "step" : "false");
    });
  }

  function paintChapters() {
    chapters.forEach((ch, i) => {
      const d = current - i;
      const a = clamp(1 - Math.abs(d) * 2.6, 0, 1);
      ch.style.visibility = a > 0 ? "visible" : "hidden";
      if (a <= 0) return;
      ch.style.opacity = a.toFixed(3);
      ch.style.transform = `translate3d(0, ${(-d * 90).toFixed(1)}px, 0)`;
      ch.style.filter = Math.abs(d) > 0.02 ? `blur(${(Math.abs(d) * 18).toFixed(1)}px)` : "none";
    });
    const nearest = Math.round(current);
    if (nearest !== active) setActive(nearest);
  }

  function tick(now) {
    const dt = Math.min(64, now - last);
    last = now;
    current += (target - current) * (1 - Math.exp(-dt / 230));
    if (Math.abs(target - current) < 1e-4) current = target;
    const v = ((current - previous) / Math.max(dt, 1)) * 16.7;
    previous = current;
    velocity += (v - velocity) * 0.25;

    const index = Math.min(STOPS - 2, Math.floor(current));
    const intro = introStart === null ? 0 : clamp((now - introStart) / 2600, 0, 1);
    scene.render({ index, mix: current - index, time: now / 1000, intro, velocity, pointer });
    paintChapters();
    frame = requestAnimationFrame(tick);
  }

  /* ---------- Entrées : molette, tactile, clavier, rail ---------- */

  const blocked = () => document.querySelector("dialog[open]") || html.classList.contains("is-ptx");
  function go(index) {
    target = clamp(index, 0, STOPS - 1);
  }

  // Un geste = un chapitre. Le verrou tient tant que la molette continue d'envoyer des
  // événements (inertie du trackpad) et au moins le temps de la transition.
  const STEP_DELTA = 30;
  const LOCK_MIN = 900;
  const LOCK_QUIET = 220;
  let wheelSum = 0;
  let lockedUntil = 0;
  let lastWheel = 0;

  function step(direction) {
    go(Math.round(target) + direction);
    lockedUntil = performance.now() + LOCK_MIN;
  }

  window.addEventListener("wheel", (event) => {
    if (blocked() || event.target.closest?.(".lang__menu, .nav__sheet")) return;
    event.preventDefault();
    const now = performance.now();
    const quiet = now - lastWheel > LOCK_QUIET;
    lastWheel = now;
    if (now < lockedUntil || (!quiet && wheelSum === Infinity)) return;
    if (quiet) wheelSum = 0;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    wheelSum += (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * unit;
    if (Math.abs(wheelSum) < STEP_DELTA) return;
    step(Math.sign(wheelSum));
    // Le reste du geste en cours est ignoré jusqu'à une pause de la molette.
    wheelSum = Infinity;
  }, { passive: false });

  let touchY = null;
  root.addEventListener("touchstart", (event) => { touchY = event.touches[0].clientY; }, { passive: true });
  root.addEventListener("touchmove", (event) => {
    if (touchY === null || blocked()) return;
    event.preventDefault();
    const dy = touchY - event.touches[0].clientY;
    if (Math.abs(dy) < 50 || performance.now() < lockedUntil) return;
    step(Math.sign(dy));
    touchY = null;
  }, { passive: false });
  root.addEventListener("touchend", () => { touchY = null; });

  document.addEventListener("keydown", (event) => {
    if (blocked() || event.target.closest?.("input, textarea, select, .lang, .nav")) return;
    const base = Math.round(target);
    const moves = { ArrowDown: base + 1, PageDown: base + 1, ArrowUp: base - 1, PageUp: base - 1, Home: 0, End: STOPS - 1 };
    if (event.key === " " && !event.target.closest?.("button, a")) moves[" "] = base + (event.shiftKey ? -1 : 1);
    if (!(event.key in moves)) return;
    event.preventDefault();
    go(moves[event.key]);
  });

  railButtons.forEach((button) => button.addEventListener("click", () => go(Number(button.dataset.go))));

  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    pointer.x = (event.clientX / innerWidth) * 2 - 1;
    pointer.y = -((event.clientY / innerHeight) * 2 - 1);
    pointer.inside = !event.target.closest?.(".nav, .lang, .login, .ab-rail, button, a");
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { pointer.inside = false; });

  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); }
  });

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    goStatic();
  });

  paintChapters();
  frame = requestAnimationFrame(tick);
  (window.karbonnLoader?.ready ?? Promise.resolve()).then(() => {
    introStart = performance.now();
    html.classList.add("is-ab-ready");
  });
}

start();
