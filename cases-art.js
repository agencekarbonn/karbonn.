/* Visuels génératifs des études de cas (canvas 2D) : affiches, maquettes, palettes, motifs…
   Chaque visuel est dessiné à n'importe quelle taille (atlas du globe ou haute définition de la page projet). */

const SANS = '"Excon", "Avenir Next", system-ui, sans-serif';
const MONO = '"Excon", "Avenir Next", system-ui, sans-serif';

export function ensureFonts() {
  if (!document.fonts?.load) return Promise.resolve();
  const loads = ["800 40px", "700 40px", "500 40px"].map((w) => document.fonts.load(`${w} "Excon"`))
    .concat(["400 20px", "500 20px"].map((w) => document.fonts.load(`${w} "Excon"`)));
  return Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const onColor = (hex, p) => (luminance(hex) > 0.36 ? (luminance(p.ink) < 0.3 ? p.ink : "#111") : (luminance(p.ink) > 0.5 ? p.ink : "#fff"));

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function font(ctx, weight, size, family = SANS, spacing = 0) {
  ctx.font = `${weight} ${size}px ${family}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing * size}px`;
}

function fit(ctx, text, maxW, maxSize, weight = 800, spacing = -0.045) {
  font(ctx, weight, 100, SANS, spacing);
  const width = ctx.measureText(text).width || 1;
  return Math.min(maxSize, (maxW / width) * 100);
}

let grainTile;
function grain(ctx, w, h, alpha = 0.07) {
  if (!grainTile) {
    grainTile = document.createElement("canvas");
    grainTile.width = grainTile.height = 160;
    const g = grainTile.getContext("2d");
    const img = g.createImageData(160, 160);
    const r = rng(7);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "overlay";
  ctx.fillStyle = ctx.createPattern(grainTile, "repeat");
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/* ---------- Monogrammes ---------- */

export function drawMark(ctx, type, cx, cy, s, color, hole) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  const h = s / 2;
  switch (type) {
    case "drop":
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.bezierCurveTo(h * 0.55, -h * 0.25, h * 0.78, h * 0.1, h * 0.78, h * 0.34);
      ctx.arc(0, h * 0.34, h * 0.78, 0, Math.PI, false);
      ctx.bezierCurveTo(-h * 0.78, h * 0.1, -h * 0.55, -h * 0.25, 0, -h);
      ctx.fill();
      ctx.fillStyle = hole;
      ctx.beginPath();
      ctx.ellipse(-h * 0.28, h * 0.3, h * 0.12, h * 0.26, -0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "bolt":
      ctx.beginPath();
      [[0.18, -1], [-0.62, 0.12], [-0.02, 0.12], [-0.2, 1], [0.62, -0.18], [0.04, -0.18]].forEach(([x, y], i) => (i ? ctx.lineTo(x * h, y * h) : ctx.moveTo(x * h, y * h)));
      ctx.closePath();
      ctx.fill();
      break;
    case "arch":
      ctx.beginPath();
      ctx.moveTo(-h * 0.8, h);
      ctx.lineTo(-h * 0.8, -h * 0.2);
      ctx.arc(0, -h * 0.2, h * 0.8, Math.PI, 0);
      ctx.lineTo(h * 0.8, h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = hole;
      ctx.beginPath();
      ctx.moveTo(-h * 0.36, h);
      ctx.lineTo(-h * 0.36, -h * 0.12);
      ctx.arc(0, -h * 0.12, h * 0.36, Math.PI, 0);
      ctx.lineTo(h * 0.36, h);
      ctx.closePath();
      ctx.fill();
      break;
    case "grid":
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        if ((i + j) % 4 === 3) continue;
        rr(ctx, -h + i * h * 0.7, -h + j * h * 0.7, h * 0.58, h * 0.58, (i * j) % 2 ? h * 0.29 : h * 0.06);
        ctx.fill();
      }
      break;
    case "circle":
      ctx.beginPath();
      ctx.ellipse(0, 0, h * 0.72, h, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hole;
      ctx.lineWidth = h * 0.13;
      ctx.lineCap = "round";
      ctx.rotate(0.5);
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.78);
      ctx.bezierCurveTo(-h * 0.36, -h * 0.3, h * 0.36, h * 0.3, 0, h * 0.78);
      ctx.stroke();
      break;
    case "ring":
      ctx.lineWidth = h * 0.26;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      rr(ctx, -h * 0.1, -h * 0.42, h * 0.2, h * 0.84, h * 0.1);
      ctx.fill();
      rr(ctx, -h * 0.42, -h * 0.1, h * 0.84, h * 0.2, h * 0.1);
      ctx.fill();
      break;
    case "star":
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 ? h * 0.48 : h;
        i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      break;
    default:
      ctx.beginPath();
      ctx.arc(0, 0, h, 0, Math.PI * 2);
      ctx.fill();
  }
  ctx.restore();
}

/* ---------- Gabarits ---------- */

function meta(ctx, p, w, h, color, left, right) {
  const u = h / 100;
  font(ctx, 500, Math.max(7, u * 3.6), MONO, 0.06);
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(left, u * 5, u * 5);
  ctx.textAlign = "right";
  ctx.fillText(right, w - u * 5, u * 5);
  ctx.globalAlpha = 0.35;
  ctx.fillRect(u * 5, u * 11.5, w - u * 10, Math.max(1, u * 0.3));
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
}

const KINDS = {
  poster(ctx, w, h, p, project, r, variant) {
    const u = h / 100;
    const bg = variant ? p.deep : p.accent;
    const fg = onColor(bg, p);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = variant ? p.accent : p.soft;
    ctx.beginPath();
    ctx.arc(w * (0.7 + r() * 0.2), h * (0.25 + r() * 0.2), h * (0.45 + r() * 0.2), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    meta(ctx, p, w, h, fg, `N°${String(project.index + 1).padStart(2, "0")}`, `©${project.year}`);
    const words = project.name.split(" ");
    const size = Math.min(...words.map((word) => fit(ctx, word, w * 0.9, h * 0.34)));
    font(ctx, 800, size, SANS, -0.05);
    ctx.fillStyle = fg;
    ctx.textBaseline = "alphabetic";
    words.forEach((word, i) => ctx.fillText(word, u * 4.5, h - u * 6 - (words.length - 1 - i) * size * 0.86));
    drawMark(ctx, project.mark, w - u * 14, u * 26, u * 12, fg, bg);
  },

  logo(ctx, w, h, p, project) {
    const u = h / 100;
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = onColor(p.bg, p);
    ctx.globalAlpha = 0.12;
    ctx.lineWidth = Math.max(1, u * 0.25);
    for (let x = w / 2 % (u * 10); x < w; x += u * 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = h / 2 % (u * 10); y < h; y += u * 10) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    drawMark(ctx, project.mark, w / 2, h * 0.4, u * 30, p.accent, p.bg);
    const size = fit(ctx, project.name, w * 0.7, u * 11, 700, -0.03);
    font(ctx, 700, size, SANS, -0.03);
    ctx.fillStyle = onColor(p.bg, p);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(project.name, w / 2, h * 0.76);
    font(ctx, 400, Math.max(6, u * 3.4), MONO, 0.2);
    ctx.globalAlpha = 0.6;
    ctx.fillText(`EST. ${project.year - 9}`, w / 2, h * 0.86);
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  },

  palette(ctx, w, h, p) {
    const colors = [p.accent, p.deep, p.soft, p.bg, p.ink, mix(p.accent, p.soft, 0.5)];
    const cols = 3;
    const cw = w / cols;
    const ch = h / 2;
    const u = h / 100;
    colors.forEach((c, i) => {
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      ctx.fillStyle = c;
      ctx.fillRect(x, y, cw + 1, ch + 1);
      ctx.fillStyle = onColor(c, p);
      font(ctx, 500, Math.max(6, u * 3.6), MONO, 0.04);
      ctx.textBaseline = "top";
      ctx.fillText(c.toUpperCase(), x + u * 4, y + u * 4);
      ctx.globalAlpha = 0.65;
      const n = parseInt(c.slice(1), 16);
      ctx.fillText(`${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`, x + u * 4, y + u * 9);
      ctx.globalAlpha = 1;
    });
  },

  pattern(ctx, w, h, p, project, r, variant) {
    const u = h / 100;
    const bg = variant ? p.bg : p.deep;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.52);
    const colors = [p.accent, p.soft, variant ? p.deep : p.bg, mix(p.accent, bg, 0.4)];
    const pillH = u * 13;
    const label = project.name.toUpperCase();
    font(ctx, 500, u * 4.2, MONO, 0.12);
    const pillW = ctx.measureText(label).width + u * 12;
    let k = 0;
    for (let y = -h * 1.1; y < h * 1.1; y += pillH * 1.45) {
      const offset = (k % 2) * pillW * 0.55;
      for (let x = -w * 1.2 - offset; x < w * 1.2; x += pillW * 1.12) {
        const c = colors[(k + Math.floor(x / pillW)) & 3];
        ctx.fillStyle = c;
        rr(ctx, x, y, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.fillStyle = onColor(c, p);
        ctx.textBaseline = "middle";
        ctx.fillText(label, x + u * 6, y + pillH / 2 + u * 0.3);
      }
      k++;
    }
    ctx.restore();
  },

  phone(ctx, w, h, p, project, r) {
    const u = h / 100;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, p.soft);
    g.addColorStop(1, mix(p.soft, p.accent, 0.35));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const ph = h * 0.86;
    const pw = ph * 0.48;
    const draw = (cx, cy, angle, alt) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.shadowColor = "rgba(0,0,0,.28)";
      ctx.shadowBlur = u * 8;
      ctx.shadowOffsetY = u * 4;
      ctx.fillStyle = "#121212";
      rr(ctx, -pw / 2, -ph / 2, pw, ph, pw * 0.16);
      ctx.fill();
      ctx.shadowColor = "transparent";
      const sx = -pw / 2 + pw * 0.045;
      const sy = -ph / 2 + pw * 0.045;
      const sw = pw * 0.91;
      const sh = ph - pw * 0.09;
      ctx.save();
      rr(ctx, sx, sy, sw, sh, pw * 0.13);
      ctx.clip();
      ctx.fillStyle = alt ? p.deep : p.bg;
      ctx.fillRect(sx, sy, sw, sh);
      const fg = onColor(alt ? p.deep : p.bg, p);
      font(ctx, 700, sw * 0.085, SANS, -0.02);
      ctx.fillStyle = fg;
      ctx.textBaseline = "top";
      ctx.fillText(project.name, sx + sw * 0.08, sy + sh * 0.07);
      ctx.fillStyle = p.accent;
      rr(ctx, sx + sw * 0.08, sy + sh * 0.16, sw * 0.84, sh * 0.34, sw * 0.06);
      ctx.fill();
      drawMark(ctx, project.mark, sx + sw * 0.5, sy + sh * 0.33, sw * 0.32, onColor(p.accent, p), p.accent);
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.85;
      font(ctx, 800, sw * 0.11, SANS, -0.04);
      ctx.fillText(alt ? project.stats[0].value : project.year, sx + sw * 0.08, sy + sh * 0.55);
      ctx.globalAlpha = 0.25;
      for (let i = 0; i < 3; i++) { rr(ctx, sx + sw * 0.08, sy + sh * (0.68 + i * 0.05), sw * (0.84 - i * 0.18), sh * 0.022, sh * 0.011); ctx.fill(); }
      ctx.globalAlpha = 1;
      ctx.fillStyle = p.accent;
      rr(ctx, sx + sw * 0.08, sy + sh * 0.86, sw * 0.84, sh * 0.075, sh * 0.0375);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#121212";
      rr(ctx, -pw * 0.16, -ph / 2 + pw * 0.07, pw * 0.32, pw * 0.07, pw * 0.035);
      ctx.fill();
      ctx.restore();
    };
    const two = w / h > 1.15;
    if (two) draw(w * 0.36, h * 0.54, -0.12, true);
    draw(two ? w * 0.62 : w / 2, h * 0.5, two ? 0.08 : -0.04, false);
  },

  laptop(ctx, w, h, p, project, r) {
    const u = h / 100;
    ctx.fillStyle = mix(p.soft, p.bg, 0.4);
    ctx.fillRect(0, 0, w, h);
    const bw = w * 0.86;
    const bh = h * 0.78;
    const bx = (w - bw) / 2;
    const by = h * 0.13;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.22)";
    ctx.shadowBlur = u * 10;
    ctx.shadowOffsetY = u * 5;
    ctx.fillStyle = p.bg;
    rr(ctx, bx, by, bw, bh, u * 3);
    ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx, bx, by, bw, bh, u * 3);
    ctx.clip();
    ctx.fillStyle = mix(p.bg, p.ink, 0.08);
    ctx.fillRect(bx, by, bw, u * 6);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(bx + u * (4 + i * 3.4), by + u * 3, u * 1.1, 0, Math.PI * 2); ctx.fill(); });
    const fg = onColor(p.bg, p);
    font(ctx, 700, u * 4, SANS, -0.02);
    ctx.fillStyle = fg;
    ctx.textBaseline = "middle";
    ctx.fillText(project.name, bx + u * 5, by + u * 12.5);
    ctx.globalAlpha = 0.3;
    for (let i = 0; i < 3; i++) { rr(ctx, bx + bw - u * (30 - i * 8.5), by + u * 11.7, u * 6, u * 1.6, u * 0.8); ctx.fill(); }
    ctx.globalAlpha = 1;
    const size = fit(ctx, project.name.split(" ")[0], bw * 0.46, u * 17);
    font(ctx, 800, size, SANS, -0.05);
    ctx.textBaseline = "alphabetic";
    ctx.fillText(project.name.split(" ")[0], bx + u * 5, by + u * 22 + size * 0.8);
    ctx.globalAlpha = 0.25;
    for (let i = 0; i < 2; i++) { rr(ctx, bx + u * 5, by + u * 28 + size + i * u * 4, bw * (0.36 - i * 0.1), u * 1.8, u * 0.9); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.accent;
    rr(ctx, bx + u * 5, by + u * 38 + size, u * 18, u * 6, u * 3);
    ctx.fill();
    const ix = bx + bw * 0.55;
    const iw = bw * 0.4;
    ctx.fillStyle = p.accent;
    rr(ctx, ix, by + u * 18, iw, bh * 0.52, u * 2.4);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = p.soft;
    ctx.beginPath();
    ctx.arc(ix + iw * 0.8, by + u * 22, iw * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    drawMark(ctx, project.mark, ix + iw / 2, by + u * 18 + bh * 0.26, iw * 0.34, onColor(p.accent, p), p.accent);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 1 ? p.deep : mix(p.bg, p.ink, 0.07);
      rr(ctx, bx + u * 5 + i * (bw - u * 10) / 3, by + bh * 0.78, (bw - u * 10) / 3 - u * 2, bh * 0.3, u * 2);
      ctx.fill();
    }
    ctx.restore();
  },

  type(ctx, w, h, p, project, r, variant) {
    const u = h / 100;
    const bg = variant ? p.bg : p.ink;
    const fg = onColor(bg, p);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    meta(ctx, p, w, h, fg, "DM SANS", "800 · 500");
    font(ctx, 800, h * 0.56, SANS, -0.06);
    ctx.fillStyle = p.accent;
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Aa", u * 4, h * 0.66);
    font(ctx, 500, u * 5.2, SANS, -0.01);
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.85;
    ctx.fillText("ABCDEFGHIJKLMNOPQRSTUVWXYZ", u * 5, h * 0.8);
    ctx.fillText("abcdefghijklmnopqrstuvwxyz 0123456789", u * 5, h * 0.88);
    ctx.globalAlpha = 1;
    drawMark(ctx, project.mark, w - u * 16, h * 0.44, u * 16, fg, bg);
  },

  stat(ctx, w, h, p, project, r) {
    const u = h / 100;
    const bg = p.deep;
    const fg = onColor(bg, p);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    meta(ctx, p, w, h, fg, project.name.toUpperCase(), "KPI");
    const value = project.stats[0].value;
    const size = fit(ctx, value, w * 0.86, h * 0.36);
    font(ctx, 800, size, SANS, -0.05);
    ctx.fillStyle = p.accent;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(value, u * 5, h * 0.2 + size * 0.86);
    const n = 9;
    const gw = (w - u * 10) / n;
    for (let i = 0; i < n; i++) {
      const bh = h * (0.08 + 0.3 * ((i + 1) / n) ** 1.6 + r() * 0.04);
      ctx.fillStyle = i === n - 1 ? p.accent : fg;
      ctx.globalAlpha = i === n - 1 ? 1 : 0.18 + i * 0.05;
      rr(ctx, u * 5 + i * gw, h - u * 8 - bh, gw * 0.62, bh, u);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  },

  photo(ctx, w, h, p, project, r) {
    const u = h / 100;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, mix(p.soft, "#ffffff", 0.25));
    g.addColorStop(0.62, p.soft);
    g.addColorStop(1, mix(p.soft, p.deep, 0.28));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const light = ctx.createRadialGradient(w * 0.3, h * 0.2, 0, w * 0.3, h * 0.2, h * 0.9);
    light.addColorStop(0, "rgba(255,255,255,.55)");
    light.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    // ombre portée façon studio, lumière rasante
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = p.deep;
    ctx.beginPath();
    ctx.ellipse(w * 0.58, h * 0.82, h * 0.42, h * 0.06, -0.08, 0, Math.PI * 2);
    ctx.filter = `blur(${Math.max(1, u * 2)}px)`;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(w / 2, h * 0.8);
    const s = h / 100;
    const body = ctx.createLinearGradient(-30 * s, 0, 30 * s, 0);
    body.addColorStop(0, p.deep);
    body.addColorStop(0.55, p.accent);
    body.addColorStop(1, p.deep);
    ctx.fillStyle = body;
    switch (project.product) {
      case "bottle":
        rr(ctx, -20 * s, -52 * s, 40 * s, 52 * s, 6 * s); ctx.fill();
        ctx.fillStyle = p.deep; rr(ctx, -7 * s, -62 * s, 14 * s, 11 * s, 2 * s); ctx.fill();
        ctx.fillStyle = p.ink; rr(ctx, -11 * s, -74 * s, 22 * s, 13 * s, 3 * s); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.75)"; rr(ctx, -12 * s, -34 * s, 24 * s, 16 * s, 1 * s); ctx.fill();
        font(ctx, 700, 3.4 * s, SANS); ctx.fillStyle = p.deep; ctx.textAlign = "center"; ctx.fillText(project.name.toUpperCase(), 0, -24 * s);
        break;
      case "vase":
        ctx.beginPath(); ctx.moveTo(-10 * s, 0);
        ctx.bezierCurveTo(-34 * s, -12 * s, -30 * s, -42 * s, -12 * s, -54 * s);
        ctx.lineTo(-9 * s, -66 * s); ctx.lineTo(9 * s, -66 * s); ctx.lineTo(12 * s, -54 * s);
        ctx.bezierCurveTo(30 * s, -42 * s, 34 * s, -12 * s, 10 * s, 0); ctx.closePath(); ctx.fill();
        break;
      case "cup":
        ctx.lineWidth = 5 * s; ctx.strokeStyle = p.deep; ctx.beginPath(); ctx.arc(24 * s, -24 * s, 9 * s, -1.3, 1.3); ctx.stroke();
        rr(ctx, -24 * s, -46 * s, 48 * s, 46 * s, [0, 0, 14 * s, 14 * s]); ctx.fill();
        ctx.fillStyle = p.ink; ctx.beginPath(); ctx.ellipse(0, -46 * s, 24 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
        drawMark(ctx, project.mark, 0, -22 * s, 18 * s, p.bg, p.accent);
        break;
      case "device":
        ctx.rotate(-0.12);
        ctx.fillStyle = "#151515"; rr(ctx, -20 * s, -76 * s, 40 * s, 76 * s, 7 * s); ctx.fill();
        ctx.fillStyle = body; rr(ctx, -17.5 * s, -73.5 * s, 35 * s, 71 * s, 5 * s); ctx.fill();
        drawMark(ctx, project.mark, 0, -40 * s, 16 * s, onColor(p.accent, p), p.accent);
        break;
      case "card":
        ctx.rotate(-0.22);
        rr(ctx, -40 * s, -54 * s, 80 * s, 50 * s, 5 * s); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.75)"; rr(ctx, -32 * s, -44 * s, 12 * s, 9 * s, 2 * s); ctx.fill();
        font(ctx, 500, 4 * s, MONO, 0.15); ctx.fillStyle = onColor(p.accent, p); ctx.fillText("•••• 2026", -32 * s, -14 * s);
        drawMark(ctx, project.mark, 28 * s, -40 * s, 10 * s, onColor(p.accent, p), p.accent);
        break;
      default: {
        const c = 30 * s;
        ctx.fillStyle = p.accent; ctx.beginPath(); ctx.moveTo(0, -c * 2); ctx.lineTo(c * 1.1, -c * 1.45); ctx.lineTo(0, -c * 0.9); ctx.lineTo(-c * 1.1, -c * 1.45); ctx.closePath(); ctx.fill();
        ctx.fillStyle = p.deep; ctx.beginPath(); ctx.moveTo(-c * 1.1, -c * 1.45); ctx.lineTo(0, -c * 0.9); ctx.lineTo(0, 0); ctx.lineTo(-c * 1.1, -c * 0.55); ctx.closePath(); ctx.fill();
        ctx.fillStyle = mix(p.accent, p.deep, 0.5); ctx.beginPath(); ctx.moveTo(c * 1.1, -c * 1.45); ctx.lineTo(0, -c * 0.9); ctx.lineTo(0, 0); ctx.lineTo(c * 1.1, -c * 0.55); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
    // reflet vertical
    const sheen = ctx.createLinearGradient(w * 0.42, 0, w * 0.5, 0);
    sheen.addColorStop(0, "rgba(255,255,255,0)");
    sheen.addColorStop(0.5, "rgba(255,255,255,.16)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
  },
};

function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/* Dessine un visuel dans un contexte, à la position et la taille données. */
export function paintTile(ctx, kind, project, x, y, w, h, salt = 0) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  const r = rng(hash(project.slug + kind + salt));
  const variant = salt % 2;
  (KINDS[kind] ?? KINDS.poster)(ctx, w, h, project.palette, project, r, variant);
  grain(ctx, w, h, 0.09);
  ctx.restore();
}

export function renderTile(kind, project, w, h, salt = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w);
  canvas.height = Math.round(h);
  paintTile(canvas.getContext("2d"), kind, project, 0, 0, canvas.width, canvas.height, salt);
  return canvas;
}
