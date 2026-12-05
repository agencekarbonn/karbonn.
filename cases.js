/* Page Études de cas : globe interactif + page projet. */

import { CASES_I18N } from "./cases-i18n.js";
import { SERVICES_I18N } from "./services-i18n.js";
import { CLUSTER_H, CLUSTER_W, PROJECTS, SHOWCASE_LAYOUT, TILE_LAYOUT } from "./cases-data.js";
import { ensureFonts, renderTile } from "./cases-art.js";

const SERVICE_KEYS = { web: "svcWeb", ai: "svcAi", hosting: "svcHosting", uiux: "svcUiux", branding: "svcBranding", seo: "svcSeo" };
for (const [code, strings] of Object.entries(CASES_I18N)) Object.assign(I18N[code], strings);
for (const [code, strings] of Object.entries(SERVICES_I18N)) {
  for (const key of Object.values(SERVICE_KEYS)) I18N[code][key] = strings[key];
}
PROJECTS.forEach((project, index) => { project.index = index; });

const html = document.documentElement;
const root = document.querySelector(".cs");
const canvas = root.querySelector(".cs__canvas");
const cursor = root.querySelector(".cs__cursor");
const indexList = root.querySelector(".cs__index-list");
const detail = document.querySelector(".cs-detail");
const $d = (selector) => detail.querySelector(selector);
const grid = $d(".cs-detail__grid");

const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), I18N[currentLang]?.[key] ?? I18N.fr[key] ?? key);
const pad = (n) => String(n).padStart(2, "0");
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
const motionOff = () => reducedMotion.matches;

/* ---------- Index, bandeau, textes dynamiques ---------- */

indexList.innerHTML = PROJECTS.map((p) => `
  <li><button class="cs__index-item" type="button" data-index="${p.index}" style="--i:${p.index}; --swatch:${p.palette.accent}">
    <span class="cs__index-num">${pad(p.index + 1)}</span>
    <span class="cs__index-name">${p.name}</span>
    <span class="cs__index-sector"></span>
  </button></li>`).join("");
root.querySelector(".cs__index-count").textContent = pad(PROJECTS.length);
const indexItems = [...indexList.querySelectorAll(".cs__index-item")];

function renderTexts() {
  indexItems.forEach((item) => {
    item.querySelector(".cs__index-sector").textContent = t(`csSec_${PROJECTS[item.dataset.index].sector}`);
  });
  if (current) fillText(current);
}

/* ---------- Curseur ---------- */

const pointer = { x: innerWidth / 2, y: innerHeight / 2, cx: innerWidth / 2, cy: innerHeight / 2, inside: false };
let hovered = null;

function setCursorProject(project) {
  cursor.classList.toggle("is-visible", Boolean(project) && finePointer.matches);
  if (!project || cursor.dataset.project === project.slug) return;
  cursor.dataset.project = project.slug;
  cursor.style.setProperty("--swatch", project.palette.accent);
  cursor.querySelector(".cs__cursor-num").textContent = `${pad(project.index + 1)} / ${pad(PROJECTS.length)}`;
  cursor.querySelector(".cs__cursor-name").textContent = project.name;
  const tags = [t(`csSec_${project.sector}`), ...project.services.map((s) => t(SERVICE_KEYS[s])), String(project.year)].join("  ·  ");
  cursor.querySelector(".cs__cursor-track").innerHTML = `<span>${tags}  ·  </span><span>${tags}  ·  </span>`;
}

function moveCursor() {
  const k = motionOff() ? 1 : 0.18;
  pointer.cx += (pointer.x - pointer.cx) * k;
  pointer.cy += (pointer.y - pointer.cy) * k;
  const tilt = Math.max(-12, Math.min(12, (pointer.x - pointer.cx) * 0.25));
  cursor.style.transform = `translate3d(${pointer.cx}px, ${pointer.cy}px, 0) rotate(${tilt}deg)`;
}

/* ---------- Page projet ---------- */

let globe = null;
let current = null;
let busy = false;
let pushed = false;

function fillText(project) {
  $d(".cs-detail__num").textContent = `${t("csProject")} ${pad(project.index + 1)}/${pad(PROJECTS.length)}`;
  $d(".cs-detail__sector").textContent = t(`csSec_${project.sector}`);
  $d(".cs-detail__year").textContent = project.year;
  $d(".cs-detail__summary").textContent = t(`csSum_${project.slug}`);
  $d(".cs-detail__client").textContent = project.name;
  $d(".cs-detail__meta-year").textContent = project.year;
  $d(".cs-detail__meta-sector").textContent = t(`csSec_${project.sector}`);
  $d(".cs-detail__tags").innerHTML = project.services.map((s) => `<span>${t(SERVICE_KEYS[s])}</span>`).join("");
  $d(".cs-detail__stats").querySelectorAll(".cs-detail__stat-label").forEach((el, i) => { el.textContent = t(project.stats[i].key); });
  const next = PROJECTS[(project.index + 1) % PROJECTS.length];
  $d(".cs-detail__next-name").textContent = next.name;
}

function fill(project) {
  current = project;
  detail.style.setProperty("--p-accent", project.palette.accent);
  detail.style.setProperty("--p-deep", project.palette.deep);
  detail.style.setProperty("--p-soft", project.palette.soft);
  const name = $d(".cs-detail__name");
  name.setAttribute("aria-label", project.name);
  name.innerHTML = [...project.name].map((ch, i) => `<span class="cs-detail__char" aria-hidden="true" style="--i:${i}">${ch === " " ? "&nbsp;" : ch}</span>`).join("");
  grid.style.setProperty("--ratio", `${CLUSTER_W} / ${CLUSTER_H}`);
  grid.innerHTML = TILE_LAYOUT.map((r, i) => `<figure class="cs-detail__tile" style="--i:${i}; left:${(r.x / CLUSTER_W) * 100}%; top:${(r.y / CLUSTER_H) * 100}%; width:${(r.w / CLUSTER_W) * 100}%; height:${(r.h / CLUSTER_H) * 100}%"></figure>`).join("");
  $d(".cs-detail__stats").innerHTML = project.stats.map((s, i) => `<li style="--i:${i}"><span class="cs-detail__stat-value" data-value="${s.value}">${s.value}</span><span class="cs-detail__stat-label"></span></li>`).join("");
  $d(".cs-detail__showcase").innerHTML = SHOWCASE_LAYOUT.map((r) => `<figure class="cs-detail__shot" style="flex:${r.w / r.h}; aspect-ratio:${r.w} / ${r.h}"></figure>`).join("");
  fillText(project);
}

const idle = () => new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 80 }) : setTimeout(resolve, 16)));

/* Visuels haute définition dessinés un par un entre deux images, pour ne jamais bloquer l'animation */
async function paintImages(project, { chunked = true } = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const unit = Math.min(900, (grid.clientWidth / CLUSTER_W) * dpr);
  const jobs = [];
  grid.querySelectorAll(".cs-detail__tile").forEach((fig, i) => {
    jobs.push(() => fig.append(renderTile(project.tiles[i], project, TILE_LAYOUT[i].w * unit, unit, i)));
  });
  $d(".cs-detail__showcase").querySelectorAll(".cs-detail__shot").forEach((fig, i) => {
    const r = SHOWCASE_LAYOUT[i];
    const h = Math.min(1100, (fig.clientWidth / r.w) * r.h * dpr);
    jobs.push(() => fig.append(renderTile(project.showcase[i], project, (h / r.h) * r.w, h, i + 1)));
  });
  for (const job of jobs) {
    if (current !== project) return;
    if (chunked) await idle();
    job();
  }
}

function countUp() {
  detail.querySelectorAll(".cs-detail__stat-value").forEach((el, i) => {
    const text = el.dataset.value;
    const match = text.match(/\d+(?:[.,\s]\d+)*/);
    if (!match || motionOff()) return;
    const raw = match[0];
    const decimals = raw.includes(",") ? raw.split(",")[1].length : 0;
    const target = parseFloat(raw.replace(/\s/g, "").replace(",", "."));
    const t0 = performance.now() + i * 140;
    const step = (now) => {
      const k = Math.min(Math.max((now - t0) / 1400, 0), 1);
      const value = target * (1 - (1 - k) ** 3);
      const shown = decimals ? value.toFixed(decimals).replace(".", ",") : Math.round(value).toLocaleString("fr-FR").replace(/\u202f/g, " ");
      el.textContent = text.replace(raw, shown);
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = text;
    };
    requestAnimationFrame(step);
  });
}

async function openProject(project, cluster, { history: fromHistory = false, replace = false } = {}) {
  if (busy) return;
  busy = true;
  setCursorProject(null);
  globe?.setHover(null);
  fill(project);
  detail.hidden = false;
  detail.scrollTop = 0;
  detail.classList.add("is-preparing");
  html.classList.add("is-case-open");
  await nextFrame();
  const rects = [...grid.querySelectorAll(".cs-detail__tile")].map((el) => el.getBoundingClientRect());
  const flying = globe && cluster && !motionOff();
  const painting = paintImages(project, { chunked: flying });
  if (flying) await globe.open(cluster, rects);
  await painting;
  detail.classList.add("is-landed", "is-veiled");
  detail.classList.remove("is-preparing");
  await nextFrame();
  detail.classList.add("is-revealed");
  countUp();
  $d(".cs-detail__name").focus({ preventScroll: true });

  if (!fromHistory) {
    const state = { cs: project.slug };
    if (replace || pushed) history.replaceState(state, "", `#${project.slug}`);
    else { history.pushState(state, "", `#${project.slug}`); pushed = true; }
  }
  await wait(motionOff() ? 0 : 700);
  globe?.hideFlight();
  if (detail.classList.contains("is-revealed")) globe?.pause();
  busy = false;
}

async function closeProject({ history: fromHistory = false } = {}) {
  if (busy || detail.hidden) return;
  busy = true;
  // Pas de rembobinage : les visuels repartent vers le globe depuis leur position actuelle, même hors écran.
  const rects = [...grid.querySelectorAll(".cs-detail__tile")].map((el) => el.getBoundingClientRect());
  // Sortie d'un seul bloc : le contenu garde son état révélé et s'efface entier (pas de lettres qui redescendent une à une)
  detail.classList.add("is-leaving");
  detail.classList.remove("is-veiled");
  html.classList.remove("is-case-open");
  const flying = globe && globe.selected && !motionOff() ? globe.close(rects) : (globe?.resume(), Promise.resolve());
  await nextFrame();
  detail.classList.remove("is-landed");
  await Promise.all([flying, wait(motionOff() ? 0 : 650)]);
  detail.hidden = true;
  detail.classList.remove("is-leaving", "is-revealed");
  grid.innerHTML = "";
  current = null;
  if (!fromHistory && pushed) history.replaceState(null, "", location.pathname + location.search);
  pushed = false;
  busy = false;
}

async function openCluster(cluster, options) {
  if (busy || !cluster) return;
  // rotation et envol démarrent ensemble : les visuels décollent pendant que le globe se recentre
  if (!motionOff()) globe.focusCluster(cluster, 1000);
  openProject(PROJECTS[cluster.project], cluster, options);
}

function openByIndex(index, options) {
  if (globe) openCluster(globe.nearest(index), options);
  else openProject(PROJECTS[index], null, options);
}

$d(".cs-detail__close").addEventListener("click", () => {
  if (pushed && history.state?.cs) history.back();
  else closeProject();
});

/* Projet suivant : un volet liquide aux couleurs du prochain projet recouvre la page,
   le contenu change dessous, puis le volet repart vers le haut. */
const wipe = document.querySelector(".cs-wipe");
const wipePanel = wipe.querySelector(".cs-wipe__panel");
const wipeName = wipe.querySelector(".cs-wipe__name");

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

function play(el, keyframes, duration, easing = "cubic-bezier(.77, 0, .18, 1)") {
  return el.animate(keyframes, { duration, easing, fill: "forwards" }).finished.catch(() => {});
}

async function nextProject() {
  if (busy || !current) return;
  busy = true;
  const next = PROJECTS[(current.index + 1) % PROJECTS.length];
  const cluster = globe?.nearest(next.index) ?? null;
  const swap = async () => {
    fill(next);
    detail.classList.add("is-swapping");
    detail.classList.remove("is-revealed");
    detail.scrollTop = 0;
    await nextFrame();
    await paintImages(next, { chunked: false });
    if (cluster) globe.select(cluster);
    history.replaceState({ cs: next.slug }, "", `#${next.slug}`);
    pushed = true;
    detail.classList.remove("is-swapping");
  };

  if (motionOff()) {
    await swap();
    detail.classList.add("is-revealed");
    $d(".cs-detail__name").focus({ preventScroll: true });
    busy = false;
    return;
  }

  const bg = next.palette.accent;
  wipe.style.setProperty("--w-bg", bg);
  wipe.style.setProperty("--w-ink", luminance(bg) > 0.55 ? "#000" : "#fff");
  wipe.querySelector(".cs-wipe__num").textContent = `${pad(next.index + 1)} / ${pad(PROJECTS.length)}`;
  wipeName.innerHTML = [...next.name].map((ch, i) => `<span style="--i:${i}">${ch === " " ? "&nbsp;" : ch}</span>`).join("");
  wipe.hidden = false;
  wipe.classList.remove("is-out");
  await nextFrame();
  wipe.classList.add("is-in");
  await play(wipePanel, [
    { transform: "translate3d(0, 100%, 0)", borderRadius: "50% 50% 0 0 / 34vh 34vh 0 0" },
    { transform: "translate3d(0, 0, 0)", borderRadius: "0 0 0 0 / 0 0 0 0" },
  ], 900);
  await Promise.all([swap(), wait(380)]);
  wipe.classList.add("is-out");
  detail.classList.add("is-revealed");
  countUp();
  await play(wipePanel, [
    { transform: "translate3d(0, 0, 0)", borderRadius: "0 0 0 0 / 0 0 0 0" },
    { transform: "translate3d(0, -100%, 0)", borderRadius: "0 0 50% 50% / 0 0 34vh 34vh" },
  ], 1000);
  wipe.hidden = true;
  wipe.classList.remove("is-in", "is-out");
  $d(".cs-detail__name").focus({ preventScroll: true });
  busy = false;
}

$d(".cs-detail__next").addEventListener("click", nextProject);

window.addEventListener("popstate", () => {
  const slug = location.hash.slice(1);
  const project = PROJECTS.find((p) => p.slug === slug);
  if (project && !current) openByIndex(project.index, { history: true });
  else if (!project && current) closeProject({ history: true });
});

document.addEventListener("keydown", (event) => {
  if (document.querySelector("dialog[open]") || event.target.closest?.("input, textarea, select")) return;
  if (event.key === "Escape" && current) {
    event.preventDefault();
    $d(".cs-detail__close").click();
    return;
  }
  if (current || !globe) return;
  const moves = { ArrowLeft: [-0.9, 0], ArrowRight: [0.9, 0], ArrowUp: [0, -0.7], ArrowDown: [0, 0.7] };
  if (moves[event.key] && !event.target.closest?.(".nav, .lang")) {
    event.preventDefault();
    globe.nudge(...moves[event.key]);
  }
});

/* Parallaxe douce de la vitrine pendant le défilement de la page projet */
detail.addEventListener("scroll", () => {
  if (motionOff()) return;
  detail.querySelectorAll(".cs-detail__shot canvas").forEach((c) => {
    const r = c.parentElement.getBoundingClientRect();
    c.style.transform = `translate3d(0, ${(r.top + r.height / 2 - innerHeight / 2) * -0.06}px, 0) scale(1.08)`;
  });
}, { passive: true });

/* ---------- Globe et interactions ---------- */

function bindGlobe() {
  const drag = { id: null, x: 0, y: 0, sx: 0, sy: 0, t: 0, moved: false, samples: [] };

  canvas.addEventListener("pointerdown", (event) => {
    if (busy || current || event.button > 0) return;
    drag.id = event.pointerId;
    drag.x = drag.sx = event.clientX;
    drag.y = drag.sy = event.clientY;
    drag.t = performance.now();
    drag.moved = false;
    drag.samples = [];
    globe.dragging.active = true;
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (busy || current) return;
    if (drag.id === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (!drag.moved && Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy) > 6) {
        drag.moved = true;
        html.classList.add("is-globe-dragging");
        globe.setHover(null);
        setCursorProject(null);
      }
      if (drag.moved) globe.drag(dx, dy);
      drag.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
      if (drag.samples.length > 6) drag.samples.shift();
      return;
    }
    if (event.pointerType !== "mouse") return;
    const cluster = globe.pick(event.clientX, event.clientY);
    if (cluster !== hovered) {
      hovered = cluster;
      globe.setHover(cluster);
      setCursorProject(cluster ? PROJECTS[cluster.project] : null);
      canvas.style.cursor = cluster ? "pointer" : "";
    }
  });

  const release = (event) => {
    if (drag.id !== event.pointerId) return;
    drag.id = null;
    globe.dragging.active = false;
    html.classList.remove("is-globe-dragging");
    if (drag.moved) {
      const first = drag.samples[0];
      const last = drag.samples[drag.samples.length - 1];
      const dt = last && first ? (last.t - first.t) / 1000 : 0;
      if (dt > 0 && performance.now() - last.t < 90) globe.fling((last.x - first.x) / dt, (last.y - first.y) / dt);
      return;
    }
    if (event.type === "pointercancel") return;
    const cluster = globe.pick(event.clientX, event.clientY);
    if (cluster) openCluster(cluster);
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => {
    if (drag.id !== null) return;
    hovered = null;
    globe.setHover(null);
    setCursorProject(null);
  });

  root.addEventListener("wheel", (event) => {
    if (current || busy) return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 16 : 1;
    globe.nudge(-event.deltaX * scale * 0.0032, -event.deltaY * scale * 0.0032);
  }, { passive: false });

  indexItems.forEach((item) => {
    const project = PROJECTS[item.dataset.index];
    const preview = () => {
      if (busy || current) return;
      const cluster = globe.nearest(project.index);
      globe.focusCluster(cluster, 900);
      globe.setHover(cluster);
      hovered = cluster;
    };
    item.addEventListener("pointerenter", preview);
    item.addEventListener("focus", preview);
    item.addEventListener("pointerleave", () => { globe.setHover(null); hovered = null; });
    item.addEventListener("blur", () => { globe.setHover(null); hovered = null; });
  });

  let lastSpeed = 0;
  globe.onSpeed = (speed) => {
    if (Math.abs(speed - lastSpeed) < 0.015 && !(speed < 0.015 && lastSpeed > 0)) return;
    lastSpeed = speed < 0.015 ? 0 : speed;
    root.style.setProperty("--cs-speed", lastSpeed.toFixed(3));
  };

  globe.onFrame = () => moveCursor();
}

indexItems.forEach((item) => item.addEventListener("click", () => openByIndex(Number(item.dataset.index))));

/* Sans WebGL : l'index devient une grille de vignettes */
function fallback() {
  html.classList.add("cs-no-gl");
  indexItems.forEach((item) => {
    const p = PROJECTS[item.dataset.index];
    const thumb = renderTile(p.tiles[0], p, 640, 400, 0);
    thumb.className = "cs__index-thumb";
    item.prepend(thumb);
  });
}

/* ---------- Démarrage ---------- */

document.addEventListener("langchange", renderTexts);
applyLang(currentLang);
renderTexts();

const ready = window.karbonnLoader?.ready ?? Promise.resolve();
ensureFonts().then(async () => {
  try {
    const { createGlobe } = await import("./cases-globe.js");
    globe = createGlobe(canvas, {
      projects: PROJECTS,
      reducedMotion: motionOff(),
      colors: { paper: "#f7f6f2", surface: "#eeede6", ink: "#000000", accent: "#0C04FF", rim: "#CDF2FF" },
    });
  } catch {
    globe = null;
  }
  if (!globe) fallback();
  else {
    bindGlobe();
    globe.resume();
  }
  await ready;
  html.classList.add("is-cs-ready");
  await globe?.intro();
  const deep = PROJECTS.find((p) => p.slug === location.hash.slice(1));
  if (deep) openByIndex(deep.index, { history: true });
});
