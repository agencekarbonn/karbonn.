/* Page Services : conversation avec l'assistant Karbonn, bulles de verre liquide dans la fumée */

import { APPWRITE } from "./appwrite-config.js";
import { createBrief, estimate, mergeBrief } from "./services-engine.js";
import { ask, createDialog, isComplete, nextTopic, respond } from "./services-dialog.js";
import { DIALOG_I18N } from "./services-dialog-i18n.js";
import { SERVICES_I18N } from "./services-i18n.js";

for (const [code, strings] of Object.entries(SERVICES_I18N)) Object.assign(I18N[code], strings, DIALOG_I18N[code]);

const root = document.querySelector(".svc");
const canvas = root.querySelector(".svc__canvas");
const thread = root.querySelector(".chat__thread");
const chipsEl = root.querySelector(".chat__chips");
const composer = root.querySelector(".chat__composer");
const input = root.querySelector(".chat__input");

// Libellé d'un service : svc + identifiant (web → svcWeb, social → svcSocial…).
const nameKey = (id) => `svc${id[0].toUpperCase()}${id.slice(1)}`;
const LOCALES = { fr: "fr-FR", en: "en-GB", de: "de-DE", es: "es-ES", pt: "pt-PT", it: "it-IT", zh: "zh-CN" };

const finePointer = window.matchMedia("(pointer: fine)");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const still = () => reducedMotion.matches;
const locale = () => LOCALES[currentLang] ?? "fr-FR";
const has = (key) => I18N[currentLang][key] != null || I18N.fr[key] != null;
const clamp = (value, max) => Math.max(-max, Math.min(max, value));

let brief = createBrief();
let history = [];
// Phrases libres saisies par le visiteur, transmises à l'équipe avec la demande.
let notes = [];
let stage = "intro";
let result = null;
let resultCard = null;
let busy = true;

/* ---------- Libellés ---------- */

// Espace insécable classique pour garder un espacement lisible dans les montants.
const money = (value) => new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value).replace(/\u202f/g, "\u00a0");
const listOf = (items) => (Intl.ListFormat ? new Intl.ListFormat(locale(), { type: "conjunction" }).format(items) : items.join(", "));
const optionLabel = (field, value) => tr(`svcO_${field}_${value}`);

function weeksText({ weeksLow, weeksHigh }) {
  return weeksLow === weeksHigh ? tr("svcResWeek", { n: weeksLow }) : tr("svcResWeeks", { min: weeksLow, max: weeksHigh });
}

function rangeText(estimateLike) {
  return estimateLike.low
    ? `${money(estimateLike.low)} – ${money(estimateLike.high)}`
    : `${money(estimateLike.monthlyLow)} – ${money(estimateLike.monthlyHigh)} ${tr("svcResPerMonth")}`;
}

function describe(partial) {
  const parts = (partial.services ?? []).map((id) => (partial.options?.[id] ? optionLabel(id, partial.options[id]) : tr(nameKey(id))));
  for (const field of ["scale", "timeline", "budget"]) if (partial[field]) parts.push(optionLabel(field, partial[field]));
  return listOf(parts);
}

function words(text) {
  if (window.Intl?.Segmenter) return [...new Intl.Segmenter(currentLang, { granularity: "word" }).segment(text)].map((part) => part.segment);
  return text.split(/(\s+)/);
}

/* ---------- Bulles : le HTML porte le texte, la scène dessine le verre ---------- */

let scene = null;
let bubbles = [];
// Bulles traduisibles : contenu → fonction qui produit le texte dans la langue courante.
const labels = new Map();

function fillText(body, text) {
  const spoken = document.createElement("span");
  spoken.className = "sr-only";
  spoken.textContent = text;
  const visual = document.createElement("span");
  visual.className = "msg__text";
  visual.setAttribute("aria-hidden", "true");
  words(text).forEach((word, i) => {
    if (/^\s+$/.test(word)) return visual.append(word);
    const span = document.createElement("span");
    span.className = "msg__word";
    span.style.setProperty("--w", Math.min(i, 60));
    span.textContent = word;
    visual.append(span);
  });
  body.replaceChildren(spoken, visual);
}

function typingDots() {
  const wrap = document.createElement("span");
  wrap.className = "msg__dots";
  const spoken = document.createElement("span");
  spoken.className = "sr-only";
  spoken.textContent = tr("svcTyping");
  wrap.append(spoken);
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("span");
    dot.setAttribute("aria-hidden", "true");
    wrap.append(dot);
  }
  return wrap;
}

const rectOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

// Suggestion touchée : la bulle du visiteur en jaillit.
let launchRect = null;

// Point de départ : les bulles de l'assistant naissent de la fumée du bord gauche,
// celles du visiteur se détachent de la suggestion touchée, sinon de la barre de saisie.
function originFor(role, goal) {
  if (role === "user" && launchRect) {
    const from = launchRect;
    launchRect = null;
    return from;
  }
  if (role === "user") {
    const c = rectOf(composer);
    return { x: c.x + c.w - Math.min(goal.w, 120), y: c.y, w: Math.min(goal.w, 120), h: c.h };
  }
  return { x: -70, y: goal.y + goal.h / 2 - 22, w: 44, h: 44 };
}

function settle(msg) {
  requestAnimationFrame(() => requestAnimationFrame(() => msg.classList.add("is-in")));
}

function addMessage(role, content, type) {
  const msg = document.createElement("div");
  msg.className = `msg msg--${role}`;
  const body = document.createElement("div");
  body.className = "msg__body";
  body.append(content);
  msg.append(body);
  thread.append(msg);
  pinned = true;
  if (role === "user") root.classList.remove("is-opening");
  if (!scene) {
    settle(msg);
    return msg;
  }
  const goal = rectOf(body);
  const from = originFor(role, goal);
  track(body, msg, role, type, from);
  if (role === "user") {
    scene.splat(from.x + from.w / 2, innerHeight, 0, -520, 0.6, 0.01);
    impulse.y += 0.01;
  } else {
    scene.splat(0, goal.y + goal.h / 2, 480, 0, 0.7, 0.012);
    impulse.x += 0.012;
  }
  return msg;
}

function track(el, msg, role, type, from) {
  bubbles.push({
    el, msg, role, type, born: performance.now(), ...from,
    v: { x: 0, y: 0, w: 0, h: 0 }, trail: { x: 0, y: 0 }, alpha: 0, seed: Math.random() * 100, leaving: null, settled: false,
  });
}

// La bulle « écrit… » se transforme en message : le verre s'étire jusqu'à sa nouvelle taille.
function morph(msg, type) {
  msg.classList.remove("is-in", "is-typing");
  const bubble = bubbles.find((b) => b.msg === msg);
  if (!bubble) return settle(msg);
  bubble.type = type;
  bubble.settled = false;
  bubble.born = performance.now() - 250;
}

// Le verre repart se dissoudre dans la fumée du bord, puis l'élément est retiré.
function untrack(msg, done) {
  msg.classList.add("is-leaving");
  const bubble = bubbles.find((b) => b.msg === msg);
  if (bubble) {
    const out = bubble.role === "user" ? innerWidth + 40 : -90;
    bubble.leaving = { x: out, y: bubble.y + bubble.h / 2 - 20, w: 40, h: 40 };
    scene?.splat(bubble.role === "user" ? innerWidth : 0, bubble.y + bubble.h / 2, bubble.role === "user" ? 260 : -260, 0, 0, 0.01);
  }
  setTimeout(() => {
    bubbles = bubbles.filter((b) => b.msg !== msg);
    done();
  }, still() ? 0 : 650);
}

function removeMessage(msg) {
  if (msg.classList.contains("is-leaving")) return;
  untrack(msg, () => {
    labels.delete(msg.firstElementChild);
    msg.remove();
  });
}

/*
 * Le fil reste collé au dernier message : chaque nouveau message, une bulle qui grandit ou les
 * suggestions qui réduisent la hauteur du fil le font redescendre en douceur. Si le visiteur
 * remonte lire l'historique, on le laisse faire jusqu'au prochain message.
 */
let pinned = true;
let touchY = 0;

function follow() {
  if (pinned) {
    const max = thread.scrollHeight - thread.clientHeight;
    const gap = max - thread.scrollTop;
    if (Math.abs(gap) > 0.5) thread.scrollTop = still() ? max : thread.scrollTop + gap * 0.18 + Math.sign(gap) * 0.5;
  }
  requestAnimationFrame(follow);
}

const nearBottom = () => thread.scrollHeight - thread.clientHeight - thread.scrollTop < 40;
thread.addEventListener("wheel", (event) => { pinned = event.deltaY > 0 && nearBottom(); }, { passive: true });
thread.addEventListener("touchstart", (event) => { touchY = event.touches[0].clientY; }, { passive: true });
thread.addEventListener("touchmove", (event) => { pinned = event.touches[0].clientY < touchY && nearBottom(); }, { passive: true });
requestAnimationFrame(follow);

const liveMessages = () => [...thread.children].filter((msg) => !msg.classList.contains("is-leaving"));

/* ---------- Dialogue ---------- */

// Fil de la conversation, transmis à l'IA distante quand elle est configurée.
let transcript = [];
let dialog = createDialog();
let topic = null;
let suggestions = [];
let acks = 0;
// Le visiteur a demandé à écrire sa propre réponse plutôt que de toucher une suggestion.
let writing = false;

const ackOf = (i) => {
  const list = tr("dlgAcks").split("|");
  return list[i % list.length];
};

function userSay(source) {
  const text = typeof source === "function" ? source() : source;
  const msg = addMessage("user", document.createElement("span"), 1);
  fillText(msg.firstElementChild, text);
  if (typeof source === "function") labels.set(msg.firstElementChild, source);
  transcript.push({ role: "user", text });
}

// source : fonction qui renvoie le texte, ou promesse d'une telle fonction (réponse en cours de calcul).
async function botSay(source) {
  const msg = addMessage("bot", typingDots(), 3);
  msg.classList.add("is-typing");
  const started = performance.now();
  const textOf = typeof source === "function" ? source : await source;
  const text = textOf();
  const pause = still() ? 0 : Math.min(1500, 480 + text.length * 13) - (performance.now() - started);
  await delay(Math.max(0, pause));
  fillText(msg.firstElementChild, text);
  labels.set(msg.firstElementChild, textOf);
  morph(msg, 0);
  transcript.push({ role: "assistant", text });
  await delay(still() ? 0 : 260);
  return msg;
}

async function speak(source) {
  busy = true;
  setChips([]);
  await botSay(source);
  busy = false;
}

function snapshot() {
  history.push({ brief, stage, result, dialog, topic, suggestions, notes: [...notes], count: liveMessages().length, said: transcript.length });
}

async function start() {
  stage = "intro";
  busy = true;
  await botSay(() => tr("svcIntro"));
  await speak(() => tr("svcQ_services"));
  stage = "talk";
  renderChips();
}

// Question suivante, choisie selon ce que l'on sait déjà ; ack : accusé de réception en tête de bulle.
async function askNext(ack = null) {
  suggestions = [];
  writing = false;
  if (isComplete(brief, dialog)) return showResult();
  const next = nextTopic(brief, dialog);
  topic = next;
  if (!next) {
    stage = "talk";
    await speak(() => tr("dlgVague"));
    return renderChips();
  }
  dialog = ask(dialog, next);
  await speak(() => (ack == null ? tr(next.ask) : `${ackOf(ack)} ${tr(next.ask)}`));
  stage = "talk";
  renderChips();
}

async function chooseChoice(index, from) {
  if (busy || !topic) return;
  snapshot();
  launchRect = from;
  const choice = topic.choices(brief)[index];
  userSay(() => tr(choice.label));
  brief = mergeBrief(brief, choice.apply);
  await askNext(acks++);
}

function back() {
  if (busy) return;
  const previous = history.pop();
  if (!previous) return;
  ({ brief, stage, result, dialog, topic, suggestions } = previous);
  notes = previous.notes;
  writing = false;
  if (stage !== "result") hidePanel();
  transcript = transcript.slice(0, previous.said);
  liveMessages().slice(previous.count).forEach(removeMessage);
  if (resultCard && !resultCard.isConnected) resultCard = null;
  renderChips();
}

async function restart() {
  if (busy) return;
  busy = true;
  setChips([]);
  hidePanel();
  root.classList.add("is-opening");
  const all = liveMessages();
  all.reverse().forEach((msg, i) => setTimeout(() => removeMessage(msg), still() ? 0 : i * 45));
  await delay(still() ? 0 : 700 + all.length * 45);
  brief = createBrief();
  history = [];
  notes = [];
  transcript = [];
  dialog = createDialog();
  topic = null;
  suggestions = [];
  result = null;
  resultCard = null;
  await start();
}

function shake(element) {
  element.animate(
    [{ transform: "none" }, { transform: "translateX(-7px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-3px)" }, { transform: "none" }],
    { duration: 420, easing: "ease-out" },
  );
}

/* ---------- Suggestions de réponse ---------- */

function chip(label, onClick, { hint = "", variant = "" } = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `chat__chip${variant ? ` chat__chip--${variant}` : ""}`;
  const name = document.createElement("span");
  name.className = "chat__chip-label";
  name.textContent = label;
  button.append(name);
  if (hint) {
    const small = document.createElement("span");
    small.className = "chat__chip-hint";
    small.textContent = hint;
    button.append(small);
  }
  button.addEventListener("click", () => onClick(rectOf(button)));
  return button;
}

function setChips(list) {
  chipsEl.classList.remove("is-in");
  list.forEach((button, i) => button.style.setProperty("--i", i));
  chipsEl.replaceChildren(...list);
  if (list.length) requestAnimationFrame(() => requestAnimationFrame(() => chipsEl.classList.add("is-in")));
}

// Réponses fermées proposées : la barre de saisie s'efface (un bouton permet de la rappeler).
function setComposer(open) {
  root.classList.toggle("is-composer-hidden", !open);
  composer.inert = !open;
  if (!open && document.activeElement === input) input.blur();
}

function openWriting() {
  writing = true;
  renderChips();
  input.focus({ preventScroll: true });
}

function renderChips() {
  if (stage === "result" && result) {
    renderResultActions();
    setComposer(false);
    return setChips([]);
  }
  if (busy) return setChips([]);
  const list = [];
  let closed = false;
  if (stage === "talk" && suggestions.length) {
    suggestions.forEach((text) => list.push(chip(text, (from) => send(text, from))));
  } else if (stage === "talk" && topic) {
    topic.choices(brief).forEach((choice, i) => {
      list.push(chip(tr(choice.label), (from) => chooseChoice(i, from), { hint: has(choice.hint ?? "") ? tr(choice.hint) : "" }));
    });
    closed = !writing;
    if (closed) list.push(chip(tr("dlgWrite"), openWriting, { variant: "write" }));
  }
  if (history.length) list.push(chip(tr("svcBack"), back, { variant: "back" }));
  setComposer(!closed);
  setChips(list);
}

/* ---------- Texte libre : vraie IA si la fonction est configurée, sinon conversation locale ---------- */

async function talkRemote() {
  if (!APPWRITE.briefFunctionId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${APPWRITE.endpoint}/functions/${APPWRITE.briefFunctionId}/executions`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-appwrite-project": APPWRITE.projectId },
      body: JSON.stringify({
        body: JSON.stringify({ messages: transcript.slice(-16), brief, lang: currentLang }),
        async: false,
        path: "/",
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    });
    if (!response.ok) return null;
    const execution = await response.json();
    const data = JSON.parse(execution.responseBody || "{}");
    return data.status === "ok" && data.reply ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const INTENT_REPLIES = { greeting: "dlgGreeting", thanks: "dlgThanks", price: "dlgPrice", help: "dlgHelp", vague: "dlgVague", unclear: "dlgUnclear" };

// Réponse locale : ce que dit l'assistant, puis la suite (question suivante ou non).
function understandLocally(text) {
  const { brief: next, kind, added } = respond(brief, dialog, text);
  brief = next;
  if (kind !== "ok") return { say: () => tr(INTENT_REPLIES[kind]), then: kind === "unclear" || !topic ? "stay" : "ask" };
  notes = [...notes, text].slice(-5);
  const ack = acks++;
  if (added?.services.length) return { say: () => `${ackOf(ack)} ${tr("dlgNoted", { list: describe(added) })}`, then: "ask" };
  return { say: null, then: "ask", ack };
}

async function send(text, from = null) {
  if (busy) return shake(composer);
  snapshot();
  launchRect = from;
  userSay(text);
  busy = true;
  setChips([]);
  root.classList.add("is-thinking");
  const remote = await talkRemote();
  if (remote) {
    notes = [...notes, text].slice(-5);
    brief = mergeBrief(brief, remote.brief ?? {});
    suggestions = (remote.suggestions ?? []).slice(0, 4);
    topic = null;
    root.classList.remove("is-thinking");
    await botSay(() => remote.reply);
    busy = false;
    if (remote.done && (brief.services.length || brief.outOfScope)) return showResult();
    stage = "talk";
    return renderChips();
  }
  const outcome = understandLocally(text);
  root.classList.remove("is-thinking");
  busy = false;
  if (outcome.say) await speak(outcome.say);
  if (outcome.then === "ask") return askNext(outcome.say ? null : outcome.ack);
  renderChips();
}

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return shake(composer);
  if (busy) return shake(composer);
  input.value = "";
  send(text);
});

/* ---------- Estimation ---------- */

const panelEl = root.querySelector(".svc-result");
const panelGlass = root.querySelector(".svc-result__panel");
const panelBody = root.querySelector(".svc-result__body");

// Deux colonnes : le montant à gauche, le récapitulatif et les actions à droite.
function buildResult() {
  const card = document.createElement("div");
  card.className = "res";
  const columns = { main: ["badge", "amount", "terms", "verdict", "alt"], side: ["recap", "note", "actions"] };
  for (const [column, names] of Object.entries(columns)) {
    const wrap = document.createElement("div");
    wrap.className = `res__${column}`;
    for (const name of names) {
      const el = document.createElement(name === "recap" ? "dl" : name === "actions" ? "div" : "p");
      el.className = `res__${name}`;
      wrap.append(el);
    }
    card.append(wrap);
  }
  return card;
}

function renderResultActions() {
  const actions = resultCard?.querySelector(".res__actions");
  if (!actions) return;
  const button = (label, onClick, variant) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `res__action${variant ? ` res__action--${variant}` : ""}`;
    el.textContent = label;
    el.addEventListener("click", onClick);
    return el;
  };
  actions.replaceChildren(
    button(tr(result.feasible ? "svcResCta" : "svcResTalk"), openRequest, "primary"),
    ...(history.length ? [button(tr("dlgEdit"), back)] : []),
    button(tr("svcRestart"), restart, "quiet"),
  );
}

// L'estimation s'ouvre en plein écran : le verre jaillit de la dernière bulle et s'étire.
function showPanel() {
  panelEl.hidden = false;
  panelEl.classList.remove("is-in", "is-leaving");
  root.classList.add("is-result");
  if (!scene) return settle(panelEl);
  const last = liveMessages().at(-1)?.firstElementChild;
  track(panelGlass, panelEl, "bot", 4, last ? rectOf(last) : { x: -70, y: innerHeight / 2, w: 44, h: 44 });
}

function hidePanel() {
  if (panelEl.hidden || panelEl.classList.contains("is-leaving")) return;
  root.classList.remove("is-result");
  untrack(panelEl, () => {
    panelEl.hidden = true;
    panelEl.classList.remove("is-leaving", "is-in");
    panelBody.replaceChildren();
    resultCard = null;
  });
}

function countUp(element, value, format) {
  if (still()) {
    element.textContent = format(value);
    return;
  }
  const begin = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - begin) / 1500);
    const eased = 1 - 2 ** (-10 * k);
    element.textContent = format(k === 1 ? value : Math.round((value * eased) / 10) * 10);
    if (k < 1 && element.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function recapRows() {
  const rows = brief.services.map((id) => [tr(nameKey(id)), brief.options[id] ? optionLabel(id, brief.options[id]) : "—"]);
  for (const [field, key] of [["scale", "svcSumScale"], ["timeline", "svcSumTimeline"], ["budget", "svcSumBudget"]]) {
    if (brief[field]) rows.push([tr(key), optionLabel(field, brief[field])]);
  }
  if (!result.reasons.includes("scope") && result.low) rows.push([tr("svcSumDelivery"), weeksText(result)]);
  return rows;
}

function fillResult(card, animate) {
  const $ = (name) => card.querySelector(`.res__${name}`);
  const scope = result.reasons.includes("scope");
  const monthlyOnly = !result.low && result.monthlyLow;
  card.classList.toggle("is-unfeasible", !result.feasible);
  $("badge").textContent = tr(result.feasible ? "svcResFeasible" : "svcResNotFeasible");

  const amount = $("amount");
  amount.hidden = scope;
  if (!scope) {
    const low = document.createElement("span");
    const high = document.createElement("span");
    high.className = "res__high";
    amount.replaceChildren(low, " ", high);
    const lowValue = monthlyOnly ? result.monthlyLow : result.low;
    const highValue = monthlyOnly ? result.monthlyHigh : result.high;
    if (animate) {
      countUp(low, lowValue, money);
      countUp(high, highValue, (value) => `– ${money(value)}`);
    } else {
      low.textContent = money(lowValue);
      high.textContent = `– ${money(highValue)}`;
    }
  }

  const terms = $("terms");
  terms.replaceChildren(scope ? "" : [tr("svcResTax"), monthlyOnly ? tr("svcResPerMonth") : weeksText(result)].join(" · "));
  if (!scope && !monthlyOnly && result.monthlyLow) {
    const monthly = document.createElement("span");
    monthly.className = "res__monthly";
    monthly.textContent = tr("svcResMonthly", { min: money(result.monthlyLow), max: money(result.monthlyHigh) });
    terms.append(monthly);
  }
  terms.hidden = scope;

  $("verdict").textContent = result.feasible ? "" : result.reasons.map((reason) => tr(`svcReason_${reason}`)).join(" ");
  $("verdict").hidden = result.feasible;
  $("alt").textContent = result.alternative
    ? tr(`svcAlt_${result.alternative.kind}`, { range: rangeText(result.alternative), weeks: weeksText(result.alternative) })
    : "";
  $("alt").hidden = !result.alternative;
  $("recap").replaceChildren(...recapRows().flatMap(([label, value]) => {
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = value;
    return [dt, dd];
  }));
  $("note").textContent = tr("svcResNote");
}

async function showResult() {
  result = estimate(brief);
  stage = "result";
  topic = null;
  suggestions = [];
  const recap = describe(brief);
  await speak(() => (recap ? tr("dlgRecap", { list: describe(brief) }) : tr("svcResIntro")));
  busy = true;
  resultCard = buildResult();
  panelBody.replaceChildren(resultCard);
  fillResult(resultCard, true);
  showPanel();
  if (scene) {
    // L'estimation arrive : la fumée des quatre bords s'élance vers le centre.
    for (const [x, y, vx, vy] of [[0, innerHeight * .3, 1, .4], [innerWidth, innerHeight * .7, -1, -.4], [innerWidth * .3, innerHeight, .3, -1], [innerWidth * .7, 0, -.3, 1]]) {
      scene.splat(x, y, vx * 800, vy * 800, 0.9, 0.016);
    }
    zoomPulse = 1;
  }
  await delay(still() ? 0 : 500);
  busy = false;
  renderChips();
  if (finePointer.matches) resultCard.querySelector(".res__action")?.focus({ preventScroll: true });
}

/* ---------- Demande de devis ---------- */

const request = document.querySelector(".svc-request");
const requestForm = request.querySelector(".svc-request__card");
const requestSteps = Object.fromEntries([...request.querySelectorAll(".svc-request__step")].map((step) => [step.dataset.step, step]));
const requestSend = request.querySelector(".svc-request__send");
const requestError = request.querySelector(".svc-request__error");
const emailInput = requestForm.elements.email;
const phoneInput = requestForm.elements.phone;
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const PHONE_RE = /^\+?[\d\s().-]{6,30}$/;
let sending = false;
let sentTo = "";

function requestRecap() {
  const scope = result.reasons.includes("scope");
  const parts = [describe({ services: brief.services, options: brief.options })];
  if (!scope) parts.push(`${rangeText(result)} ${tr("svcResTax")}`);
  return parts.filter(Boolean).join(" · ");
}

function setFieldError(field, message) {
  const wrap = field.closest(".field");
  wrap.classList.toggle("has-error", Boolean(message));
  wrap.querySelector(".field__error").textContent = message;
  field.setAttribute("aria-invalid", String(Boolean(message)));
}

function showRequestStep(name) {
  for (const [key, step] of Object.entries(requestSteps)) step.hidden = key !== name;
}

function openRequest() {
  if (!result) return;
  showRequestStep("form");
  request.querySelector(".svc-request__recap").textContent = requestRecap();
  requestError.textContent = "";
  [emailInput, phoneInput].forEach((field) => setFieldError(field, ""));
  request.showModal();
  requestAnimationFrame(() => request.classList.add("is-open"));
  emailInput.focus({ preventScroll: true });
}

function closeRequest() {
  if (!request.open) return;
  request.classList.remove("is-open");
  setTimeout(() => request.close(), still() ? 0 : 300);
}

request.querySelector(".svc-request__close").addEventListener("click", closeRequest);
request.querySelector(".svc-request__finish").addEventListener("click", closeRequest);
request.addEventListener("cancel", (event) => { event.preventDefault(); closeRequest(); });
request.addEventListener("click", (event) => { if (event.target === request) closeRequest(); });
emailInput.addEventListener("input", () => setFieldError(emailInput, ""));
phoneInput.addEventListener("input", () => setFieldError(phoneInput, ""));

async function sendRequest(payload) {
  if (!APPWRITE.quoteFunctionId) throw new Error("not_configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${APPWRITE.endpoint}/functions/${APPWRITE.quoteFunctionId}/executions`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-appwrite-project": APPWRITE.projectId },
      body: JSON.stringify({
        body: JSON.stringify(payload),
        async: false,
        path: "/",
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    });
    if (!response.ok) throw new Error(`http_${response.status}`);
    const execution = await response.json();
    const data = JSON.parse(execution.responseBody || "{}");
    if (data.status !== "ok") throw new Error(data.code || "failed");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

requestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending) return;
  const email = emailInput.value.trim();
  const phone = phoneInput.value.trim();
  const emailError = EMAIL_RE.test(email) ? "" : tr("svcReqErrEmail");
  const phoneError = !phone || PHONE_RE.test(phone) ? "" : tr("svcReqErrPhone");
  setFieldError(emailInput, emailError);
  setFieldError(phoneInput, phoneError);
  if (emailError || phoneError) {
    (emailError ? emailInput : phoneInput).focus();
    return;
  }

  sending = true;
  requestError.textContent = "";
  requestSend.classList.add("is-loading");
  requestSend.disabled = true;
  try {
    await sendRequest({ email, phone, lang: currentLang, brief, notes, company: requestForm.elements.company.value });
    sentTo = email;
    request.querySelector(".svc-request__done-text").textContent = tr("svcReqDoneText", { email });
    showRequestStep("done");
    request.querySelector("[data-step='done'] .svc-request__title").focus({ preventScroll: true });
  } catch {
    requestError.textContent = tr("svcReqErrSend");
  } finally {
    sending = false;
    requestSend.classList.remove("is-loading");
    requestSend.disabled = false;
  }
});

/* ---------- Scène : fumée, verre et flou ---------- */

const pointer = { x: innerWidth / 2, y: innerHeight / 2, inside: false };
const impulse = { x: 0, y: 0 };
let zoomPulse = 0;
let introStart = 0;
let focus = 0;
let composerAlpha = 1;
let threadAlpha = 1;
let lastScroll = thread.scrollTop;
let scrollSpeed = 0;
let last = performance.now();
let clock = 0;

function stepBubble(b, dt, now) {
  const goal = b.leaving ?? rectOf(b.el);
  const age = now - b.born;
  const soft = b.leaving || age < 1100;
  // Ressort amorti : souple et gélatineux à la naissance, ferme ensuite pour suivre le défilement.
  const k = b.leaving ? 80 : soft ? 150 : 600;
  const c = 2 * Math.sqrt(k) * (soft ? 0.5 : 1);
  for (const key of ["x", "y", "w", "h"]) {
    b.v[key] += (k * (goal[key] - b[key]) - c * b.v[key]) * dt;
    b[key] += b.v[key] * dt;
  }
  b.w = Math.max(b.w, 8);
  b.h = Math.max(b.h, 8);
  b.trail.x = clamp((b.v.x + b.v.w / 2) * 0.05, 170);
  b.trail.y = clamp((b.v.y + b.v.h / 2) * 0.05, 170);
  b.alpha += ((b.leaving ? 0 : 1) - b.alpha) * (1 - Math.exp(-dt * (b.leaving ? 5 : 9)));
  const gap = Math.abs(goal.x - b.x) + Math.abs(goal.y - b.y) + Math.abs(goal.w - b.w) + Math.abs(goal.h - b.h);
  if (!b.settled && !b.leaving && age > 360 && gap < 26) {
    b.settled = true;
    b.msg.classList.add("is-in");
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  clock += dt;

  const top = thread.scrollTop;
  scrollSpeed += ((top - lastScroll) / Math.max(dt, 1e-3) - scrollSpeed) * 0.3;
  lastScroll = top;
  const decay = Math.exp(-dt * 4);
  impulse.x *= decay;
  impulse.y *= decay;
  zoomPulse *= Math.exp(-dt * 2.2);
  focus += ((document.activeElement === input ? 1 : 0) - focus) * (1 - Math.exp(-dt * 8));

  const ease = 1 - Math.exp(-dt * 7);
  composerAlpha += ((root.classList.contains("is-composer-hidden") ? 0 : 1) - composerAlpha) * ease;
  threadAlpha += ((root.classList.contains("is-result") ? 0 : 1) - threadAlpha) * ease;

  const view = thread.getBoundingClientRect();
  const list = [];
  if (composerAlpha > 0.01) list.push({ ...rectOf(composer), vx: 0, vy: 0, alpha: composerAlpha, type: 2, radius: 999, seed: 3.1, focus });
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    stepBubble(b, dt, now);
    const panel = b.msg === panelEl;
    if (b.y > innerHeight || (!panel && b.y + b.h < view.top - 40)) continue;
    // Fondu en haut du fil, comme le masque du texte ; le fil s'efface derrière l'estimation.
    const fade = panel ? 1 : Math.min(1, Math.max(0, (b.y + b.h - view.top) / 70)) * threadAlpha;
    if (b.alpha * fade < 0.01) continue;
    list.push({ x: b.x, y: b.y, w: b.w, h: b.h, vx: b.trail.x, vy: b.trail.y, alpha: b.alpha * fade, type: b.type, radius: panel ? 40 : 24, seed: b.seed });
  }

  const intro = introStart ? Math.min(1, (now - introStart) / 2600) : 0;
  const thinking = root.classList.contains("is-thinking") || root.querySelector(".msg.is-typing") ? 1 : 0;
  scene.render({
    time: clock,
    intro: 1 - (1 - intro) ** 3,
    amp: 14 + 16 * thinking + 120 * (1 - intro) * (intro > 0 ? 1 : 0) + 60 * zoomPulse,
    pointer: { ...pointer, inside: pointer.inside && finePointer.matches && !request.open },
    bubbles: list,
    vel: { x: impulse.x, y: impulse.y - clamp((scrollSpeed / innerHeight) * 0.035, 0.08) },
    zoom: 0.2 + 0.9 * zoomPulse + 0.8 * (1 - intro),
  });
  requestAnimationFrame(frame);
}

window.addEventListener("pointermove", (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.inside = true;
}, { passive: true });
document.documentElement.addEventListener("pointerleave", () => { pointer.inside = false; });
window.addEventListener("resize", () => scene?.resize());

/* ---------- Langue ---------- */

document.addEventListener("langchange", () => {
  for (const [body, textOf] of labels) {
    if (body.isConnected) fillText(body, textOf());
    else labels.delete(body);
  }
  if (resultCard?.isConnected && result) {
    fillResult(resultCard, false);
    renderResultActions();
  }
  if (!busy) renderChips();
  if (request.open && result) {
    request.querySelector(".svc-request__recap").textContent = requestRecap();
    if (sentTo) request.querySelector(".svc-request__done-text").textContent = tr("svcReqDoneText", { email: sentTo });
  }
});

/* ---------- Démarrage ---------- */

applyLang(currentLang);

const sceneReady = still()
  ? Promise.resolve(null)
  : import("./services-scene.js").then(({ createChatScene }) => createChatScene(canvas)).catch(() => null);

sceneReady.then((created) => {
  scene = created;
  root.classList.toggle("has-webgl", Boolean(scene));
  if (scene) requestAnimationFrame(frame);
  return window.karbonnLoader?.ready ?? Promise.resolve();
}).then(() => {
  introStart = performance.now();
  setTimeout(start, still() ? 0 : 650);
});
