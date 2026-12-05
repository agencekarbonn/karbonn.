/*
 * Conversation de l'assistant Services (mode local, sans IA distante).
 * Le visiteur ne choisit jamais un service : ils sont déduits de ses phrases (parseLocal),
 * puis l'assistant pose une question à la fois selon ce qu'il sait déjà, et propose les
 * besoins complémentaires pertinents (identité, design, IA, référencement, hébergement).
 * Aucun prix ici : le calcul reste dans services-engine.js.
 */

import { BUDGETS, OPTIONS, PRICING, SCALE, SCALED, TIMELINE, interpretText, mergeBrief } from "./services-engine.js";

const has = (brief, id) => brief.services.includes(id);
const pick = (id, value) => ({ options: { [id]: value } });
const optionChoices = (id) => OPTIONS[id].map((value) => ({ label: `svcO_${id}_${value}`, hint: `svcH_${id}_${value}`, apply: pick(id, value) }));
const fieldChoices = (field, values) => values.map((value) => ({ label: `svcO_${field}_${value}`, hint: `svcH_${field}_${value}`, apply: { [field]: value } }));
const none = { label: "dlgNotNow", apply: {} };

/*
 * Sujets dans l'ordre où l'assistant les aborde. once : question de suggestion posée une seule
 * fois (offers : service proposé ; yes / no : choix appliqué pour un « oui » ou un « non » écrit en toutes lettres).
 * Les autres sujets reviennent tant que l'information manque.
 */
export const TOPICS = [
  { id: "web", ask: "dlgQ_web", when: (b) => has(b, "web") && !b.options.web, choices: () => optionChoices("web") },
  { id: "ai", ask: "dlgQ_ai", when: (b) => has(b, "ai") && !b.options.ai, choices: () => optionChoices("ai") },
  ...["uiux", "branding", "seo", "hosting", "social", "ads", "print", "content", "strategy", "emailing"].map((id) => ({
    id: `option:${id}`, ask: `svcQ_${id}`, when: (b) => has(b, id) && !b.options[id], choices: () => optionChoices(id),
  })),
  {
    id: "site", offers: "web", ask: "dlgSite", once: true, yes: 0, no: 1,
    when: (b) => has(b, "branding") && !has(b, "web") && !has(b, "uiux"),
    choices: () => [{ label: "dlgYesSite", apply: pick("web", "vitrine") }, { label: "dlgNo", apply: {} }],
  },
  {
    id: "design", offers: "uiux", ask: "dlgDesign", once: true, yes: 1, no: 0,
    when: (b) => has(b, "web") && !has(b, "uiux"),
    choices: (b) => [{ label: "dlgDesignHave", apply: {} }, { label: "dlgDesignNew", apply: pick("uiux", b.options.web === "platform" ? "product" : "site") }],
  },
  {
    id: "brand", offers: "branding", ask: "dlgBrand", once: true, yes: 2, no: 0,
    when: (b) => ["web", "uiux", "print", "social"].some((id) => has(b, id)) && !has(b, "branding"),
    choices: () => [{ label: "dlgBrandHave", apply: {} }, { label: "dlgBrandLogo", apply: pick("branding", "logo") }, { label: "dlgBrandFull", apply: pick("branding", "full") }],
  },
  {
    id: "socialMore", offers: "social", ask: "dlgSocialMore", once: true, yes: 0, no: 1,
    when: (b) => b.options.social === "setup",
    choices: () => [{ label: "dlgSocialYes", apply: pick("social", "management") }, none],
  },
  {
    id: "contentFor", offers: "content", ask: "dlgContentFor", once: true, yes: 0, no: 2,
    when: (b) => (b.options.social === "management" || has(b, "ads")) && !has(b, "content"),
    choices: () => [{ label: "svcO_content_photo", apply: pick("content", "photo") }, { label: "svcO_content_video", apply: pick("content", "video") }, none],
  },
  {
    id: "assistant", offers: "ai", ask: "dlgAi", once: true, yes: 0, no: 2,
    when: (b) => ["ecommerce", "platform"].includes(b.options.web) && !has(b, "ai"),
    choices: () => [{ label: "dlgAiYes", apply: pick("ai", "assistant") }, { label: "dlgAiAuto", apply: pick("ai", "automation") }, none],
  },
  {
    id: "seo", offers: "seo", ask: "dlgSeo", once: true, yes: 0, no: 2,
    when: (b) => has(b, "web") && b.options.web !== "platform" && !has(b, "seo"),
    choices: () => [{ label: "dlgSeoAudit", apply: pick("seo", "audit") }, { label: "dlgSeoMonthly", apply: pick("seo", "monthly") }, none],
  },
  {
    id: "host", offers: "hosting", ask: "dlgHost", once: true, yes: 0, no: 2,
    when: (b) => has(b, "web") && !has(b, "hosting"),
    choices: (b) => [
      { label: "dlgHostBasic", apply: pick("hosting", b.options.web === "platform" ? "managed" : "essential") },
      { label: "dlgHostManaged", apply: pick("hosting", b.options.web === "platform" ? "critical" : "managed") },
      { label: "dlgHostNo", apply: {} },
    ],
  },
  { id: "scale", ask: "dlgScale", when: (b) => b.services.some((id) => SCALED.includes(id)) && !b.scale, choices: () => fieldChoices("scale", Object.keys(SCALE)) },
  { id: "timeline", ask: "dlgTimeline", when: (b) => b.services.some((id) => PRICING[id][b.options[id]]?.once) && !b.timeline, choices: () => fieldChoices("timeline", Object.keys(TIMELINE)) },
  { id: "budget", ask: "dlgBudget", when: (b) => !b.budget, choices: () => fieldChoices("budget", Object.keys(BUDGETS)) },
];

const YES = /^\s*(oui|ouais|yes|yep|yeah|sure|ok|okay|d'accord|volontiers|bien s[uû]r|carr[ée]ment|absolument|ja|gerne|s[ií]|claro|sim|certo|certamente|是|好|需要|要)\b|^\s*(是|好|需要|要)/i;
const NO = /^\s*(non|nope|no|nein|n[ãa]o|pas (besoin|pour l'instant|maintenant)|not (now|really|needed)|nicht|不|没有)\b|^\s*(不|没有)|d[ée]j[àa]|already|bereits|schon|ya (tenemos|lo|la)|j[áa] temos|abbiamo gi[àa]|已经/i;

export function yesNo(text) {
  if (NO.test(text)) return "no";
  if (YES.test(text)) return "yes";
  return null;
}

export function createDialog() {
  return { asked: [], topic: null };
}

// Au-delà de trois suggestions complémentaires, l'assistant n'en propose plus : pas d'interrogatoire.
export const MAX_SUGGESTIONS = 3;

export function nextTopic(brief, dialog) {
  if (brief.outOfScope || !brief.services.length) return null;
  const suggested = dialog.asked.filter((id) => topicById(id)?.once).length;
  return TOPICS.find((topic) => (!topic.once || (!dialog.asked.includes(topic.id) && suggested < MAX_SUGGESTIONS)) && topic.when(brief)) ?? null;
}

export const topicById = (id) => TOPICS.find((topic) => topic.id === id) ?? null;

export function ask(dialog, topic) {
  return { asked: topic.once && !dialog.asked.includes(topic.id) ? [...dialog.asked, topic.id] : dialog.asked, topic: topic.id };
}

export function isComplete(brief, dialog) {
  return brief.outOfScope || (brief.services.length > 0 && !nextTopic(brief, dialog));
}

/*
 * Phrase libre du visiteur → brief mis à jour et nature de la réponse :
 * ok (information comprise), greeting | thanks | price | help, vague (rien de concret), unclear.
 * added : ce que la phrase a apporté de nouveau, pour le reformuler.
 */
export function respond(brief, dialog, text) {
  const topic = topicById(dialog.topic);
  const parsed = interpretText(text);
  // « Non, nous avons déjà des maquettes » : le refus l'emporte sur le mot-clé détecté.
  if (topic?.offers && yesNo(text) === "no") {
    const { [topic.offers]: _, ...options } = parsed.partial.options ?? {};
    parsed.partial = { ...parsed.partial, services: (parsed.partial.services ?? []).filter((id) => id !== topic.offers), options };
  }
  let next = brief;
  let added = null;
  if (parsed.intent === "brief") {
    next = mergeBrief(brief, parsed.partial);
    const services = next.services.filter((id) => !brief.services.includes(id));
    if (services.length || parsed.partial.outOfScope) added = { services, options: Object.fromEntries(services.filter((id) => next.options[id]).map((id) => [id, next.options[id]])) };
  }
  let answered = parsed.intent === "brief" && Boolean(topic) && !topic.when(next);
  if (topic && !answered && topic.when(next)) {
    const reply = yesNo(text);
    const index = reply === "yes" ? topic.yes : reply === "no" ? topic.no : undefined;
    if (index != null) {
      next = mergeBrief(next, topic.choices(next)[index].apply);
      answered = true;
    }
  }
  if (answered || parsed.intent === "brief") return { brief: next, kind: "ok", added };
  if (["greeting", "thanks", "price", "help"].includes(parsed.intent)) return { brief: next, kind: parsed.intent, added };
  return { brief: next, kind: next.services.length ? "unclear" : "vague", added };
}
