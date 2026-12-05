import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBrief, estimate, mergeBrief } from "../services-engine.js";
import { TOPICS, ask, createDialog, isComplete, nextTopic, respond, yesNo } from "../services-dialog.js";
import { DIALOG_I18N } from "../services-dialog-i18n.js";
import { SERVICES_I18N } from "../services-i18n.js";

const say = (state, text) => {
  const out = respond(state.brief, state.dialog, text);
  state.brief = out.brief;
  return out;
};
const askNext = (state) => {
  const topic = nextTopic(state.brief, state.dialog);
  if (topic) state.dialog = ask(state.dialog, topic);
  return topic?.id ?? null;
};

describe("conversation locale", () => {
  it("chaque langue a les mêmes clés, et chaque libellé utilisé existe", () => {
    const reference = Object.keys(DIALOG_I18N.fr).sort();
    for (const [lang, strings] of Object.entries(DIALOG_I18N)) assert.deepEqual(Object.keys(strings).sort(), reference, lang);
    const all = { ...SERVICES_I18N.fr, ...DIALOG_I18N.fr };
    const brief = mergeBrief(createBrief(), { options: { web: "platform", branding: "full" } });
    for (const topic of TOPICS) {
      assert.ok(all[topic.ask], topic.ask);
      for (const choice of topic.choices(brief)) assert.ok(all[choice.label], choice.label);
    }
  });

  it("déduit les services de la phrase, puis propose les besoins complémentaires", () => {
    const state = { brief: createBrief(), dialog: createDialog() };
    assert.equal(say(state, "Je voudrais une boutique en ligne pour mes bougies").kind, "ok");
    assert.deepEqual(state.brief.services, ["web"]);
    assert.equal(state.brief.options.web, "ecommerce");
    assert.equal(askNext(state), "design");
    say(state, "Non, nous avons déjà des maquettes");
    assert.ok(!state.brief.services.includes("uiux"));
    assert.equal(askNext(state), "brand");
    say(state, "Oui, il faut tout créer");
    assert.equal(state.brief.options.branding, "full");
    assert.equal(askNext(state), "assistant");
  });

  it("ne repose jamais une suggestion refusée", () => {
    const state = { brief: mergeBrief(createBrief(), { options: { web: "vitrine" } }), dialog: createDialog() };
    assert.equal(askNext(state), "design");
    say(state, "pas besoin");
    assert.notEqual(askNext(state), "design");
  });

  it("une marque seule fait proposer un site", () => {
    const state = { brief: createBrief(), dialog: createDialog() };
    say(state, "Il me faut un logo");
    assert.equal(askNext(state), "site");
  });

  it("aboutit à une estimation calculée par le moteur", () => {
    const state = { brief: createBrief(), dialog: createDialog() };
    say(state, "Un site vitrine pour mon cabinet d'architecte");
    for (let i = 0; i < 12 && !isComplete(state.brief, state.dialog); i++) {
      const id = askNext(state);
      const topic = TOPICS.find((t) => t.id === id);
      state.brief = mergeBrief(state.brief, topic.choices(state.brief).at(-1).apply);
    }
    assert.ok(isComplete(state.brief, state.dialog));
    assert.ok(estimate(state.brief).low > 0);
  });

  it("comprend la communication digitale : compte Instagram, affiche, puis l'estime", () => {
    const state = { brief: createBrief(), dialog: createDialog() };
    assert.equal(say(state, "création compte instagram professionnel").kind, "ok");
    assert.deepEqual(state.brief.options, { social: "setup" });
    assert.equal(askNext(state), "brand");
    say(state, "non on a déjà un logo");
    assert.equal(askNext(state), "socialMore");
    say(state, "oui");
    assert.equal(state.brief.options.social, "management");
    assert.equal(askNext(state), "contentFor");

    const poster = { brief: createBrief(), dialog: createDialog() };
    say(poster, "création d'une affiche publicitaire");
    assert.deepEqual(poster.brief.options, { print: "single" });
    poster.brief = mergeBrief(poster.brief, { timeline: "standard", budget: "500-2000" });
    poster.dialog = { ...poster.dialog, asked: ["brand"] };
    assert.ok(isComplete(poster.brief, poster.dialog));
    assert.ok(estimate(poster.brief).low > 0);
  });

  it("ne propose pas plus de trois besoins complémentaires", () => {
    const state = { brief: mergeBrief(createBrief(), { options: { web: "ecommerce" } }), dialog: createDialog() };
    const asked = [];
    for (let i = 0; i < 12; i++) {
      const id = askNext(state);
      if (!id) break;
      asked.push(id);
      const topic = TOPICS.find((t) => t.id === id);
      const choices = topic.choices(state.brief);
      state.brief = mergeBrief(state.brief, (topic.once ? choices[topic.no] : choices[0]).apply);
    }
    assert.equal(asked.filter((id) => TOPICS.find((t) => t.id === id).once).length, 3);
  });

  it("répond aux politesses et demande des précisions sans rien inventer", () => {
    const dialog = createDialog();
    assert.equal(respond(createBrief(), dialog, "Bonjour").kind, "greeting");
    assert.equal(respond(createBrief(), dialog, "je ne sais pas trop").kind, "vague");
    assert.deepEqual(respond(createBrief(), dialog, "je ne sais pas trop").brief.services, []);
    assert.equal(yesNo("Oui volontiers"), "yes");
    assert.equal(yesNo("Non merci"), "no");
  });
});
