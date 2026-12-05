/* Shared loader: same opaque screen before and after document navigation. */
const html = document.documentElement;
const api = window.karbonnLoader;
const root = document.querySelector(".loader");
const KEY = "karbonn:transition";
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (api && root) {
  clearTimeout(api.failsafe);
  const track = root.querySelector(".loader__track");
  const fill = root.querySelector(".loader__fill");
  const pct = root.querySelector(".loader__pct");
  const center = root.querySelector(".loader__center");
  let transition = false;
  try {
    transition = !!sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch { /* Storage may be unavailable. */ }

  // Pointe WebGL (Three.js) chargée en parallèle ; repli en fondu si WebGL est indisponible.
  let wedge = null;
  const wedgeReady = reduced ? Promise.resolve(null) : import("./loader-wedge.js")
    .then((module) => (wedge = module.createWedge(root)))
    .catch(() => null);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const EASE = "cubic-bezier(.22, 1, .36, 1)";

  let leaving = false;
  let frame = 0;
  let ready = document.readyState === "complete";
  window.addEventListener("load", () => { ready = true; }, { once: true });
  let fontsReady = !document.fonts;
  document.fonts?.ready.then(() => { fontsReady = true; }, () => { fontsReady = true; });

  function setProgress(value) {
    const amount = Math.min(1, Math.max(0, value));
    fill.style.transform = `scaleX(${amount})`;
    const percent = Math.round(amount * 100);
    if (pct) pct.textContent = `${percent}%`;
    track.setAttribute("aria-valuenow", String(percent));
  }

  function cancelAnimations() {
    [root, center, track, pct].forEach((el) => el?.getAnimations?.().forEach((animation) => animation.cancel()));
  }

  function finish() {
    if (leaving) return;
    cancelAnimationFrame(frame);
    root.style.removeProperty("opacity");
    html.classList.remove("is-ptx");
    html.classList.add("is-loader-done");
    root.classList.remove("is-gl");
    api.resolve();
  }

  // Sortie : le contenu s'efface, puis une pointe « vide » part du bord gauche et découvre la page.
  async function reveal() {
    if (!root.animate) return;
    const gl = await Promise.race([wedgeReady, wait(1200).then(() => null)]);
    if (leaving) return;
    const out = [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-16px)" }];
    center.animate(out, { duration: 380, easing: EASE, fill: "forwards" });
    track.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
    pct?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
    if (!gl) {
      await root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, delay: 130, easing: "ease-in-out", fill: "forwards" }).finished;
      return;
    }
    await wait(160);
    if (leaving) return;
    gl.draw(0, true);
    root.classList.add("is-gl");
    await gl.play({ invert: true, duration: transition ? 1000 : 1150 });
  }

  function arrive() {
    if (reduced) return finish();
    setProgress(0);
    const start = performance.now();
    const duration = transition ? 400 : 650;
    let progress = 0;
    let exiting = false;

    function tick(now) {
      if (leaving) return;
      const elapsed = now - start;
      // Stay below 100% until the document and fonts are available.
      const timed = Math.min(1, elapsed / duration);
      const available = (ready && fontsReady) || elapsed > 6500;
      const target = available && timed === 1 ? 1 : Math.min(.92, timed * .92);
      progress += (target - progress) * (1 - Math.exp(-Math.min(64, now - (tick.last ?? now)) / 55));
      tick.last = now;
      if (target === 1 && progress > .995) progress = 1;
      setProgress(progress);
      if (progress === 1 && !exiting) {
        exiting = true;
        root.classList.add("is-complete");
        reveal().then(finish, finish);
        // Release page intro while the overlay leaves, not after a blank frame.
        api.resolve();
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  function leave(href) {
    if (leaving) return;
    leaving = true;
    cancelAnimationFrame(frame);
    api.resolve();
    try { sessionStorage.setItem(KEY, "1"); } catch { /* Navigation still works. */ }
    const go = () => location.assign(href);
    if (reduced) return go();
    root.classList.remove("is-complete");
    cancelAnimations();
    setProgress(1);
    html.classList.remove("is-loader-done");
    html.classList.add("is-ptx");
    // Cover the old page before navigating. The new document starts with this same screen.
    if (!root.animate) return go();
    if (!wedge) {
      root.style.opacity = "0";
      root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: "ease-out", fill: "forwards" }).finished.then(go, go);
      return;
    }
    const duration = 950;
    wedge.draw(0, false);
    root.classList.add("is-gl");
    const show = { duration: 260, delay: duration * .72, easing: EASE, fill: "both" };
    center.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }], show);
    track.animate([{ opacity: 0 }, { opacity: 1 }], show);
    pct?.animate([{ opacity: 0 }, { opacity: 1 }], show);
    wedge.play({ invert: false, duration }).then(go, go);
  }

  api.leave = leave;

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    leaving = false;
    cancelAnimations();
    root.classList.remove("is-complete", "is-gl");
    root.style.removeProperty("opacity");
    html.classList.remove("is-loader-done");
    html.classList.add("is-ptx");
    transition = true;
    arrive();
  });

  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.target && link.target !== "_self") return;
    if (link.hasAttribute("download")) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || !/(\.html|\/)$/.test(url.pathname)) return;
    if (url.pathname === location.pathname && url.hash) return;
    event.preventDefault();
    leave(url.href);
  });

  arrive();
}
