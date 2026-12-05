# AgenceV12 — notes projet

Site statique (HTML/CSS/JS sans framework) + fonction Appwrite pour la connexion.

## Lancer en local

- `python3 -m http.server 8000` depuis la racine, puis http://localhost:8000

## Vérifications

- Syntaxe JS : `node --check <fichier>.js` (script.js, quote.js, footer.js, connexion.js…)
- Fonction de connexion : `cd functions/login-guard && npm install && npm test`
- Moteur + traductions de la page Services : `node --test tests/*.test.mjs` (depuis la racine)
- Fonction brief-parser : `cd functions/brief-parser && npm test`

## Page Services (assistant de projet)

- `services.html` / `services.css` / `services.js` + `services-engine.js` (questions, grille tarifaire PROVISOIRE dans `PRICING`, faisabilité), `services-i18n.js`, `services-scene.js` (WebGL brut).
- Les prix sont toujours calculés par `services-engine.js`, jamais par l'IA. L'IA (fonction `functions/brief-parser`, Gemini gratuit) ne fait qu'extraire un brief du texte libre ; si `briefFunctionId` est vide dans `appwrite-config.js`, seul le parseur local `parseLocal` est utilisé.
- Les listes de valeurs de `functions/brief-parser/src/main.js` (`ENUMS`) doivent rester identiques à celles du moteur (un test le vérifie).
- La fin du parcours ouvre la modale de devis préremplie via `openQuoteWith()` (quote.js).
- Navigation entre pages : attribut `data-href` sur les liens de la nav + `data-page` sur `<body>`.
- CTA « Discutons » : pilule rouge dans la navigation, vague blanche au survol dans `cta-wave.js` (shader Three.js, amplitude liée à la vitesse du pointeur, un rendu seulement pendant l'effet). Repli CSS si WebGL indisponible ou mouvement réduit.

## Connexion (Appwrite + Mailgun)

- Page : `connexion.html` / `connexion.css` / `connexion.js` (+ `connexion-i18n.js`, `appwrite-config.js` public).
- Le lien « Contactez-nous » ouvre la modale de devis (`quote.js`, chargé en defer AVANT `connexion.js` : le module lit le `QUOTE_I18N` global du script classique et le fusionne dans `AUTH_I18N`). `quote.js` fonctionne sans les globales de `script.js` : dictionnaire de repli, popover `.talk` facultatif, langue lue via `document.documentElement.lang`. `connexion.js` expose `window.reducedMotion` et dispatche `langchange`.
- Fonction serveur : `functions/login-guard` (seule à vérifier le mot de passe, décider du code OTP, envoyer l'email Mailgun et émettre le jeton de session).
- Tables : `npm run setup` dans `functions/login-guard` (variables APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_API_KEY).
- Ne jamais mettre de clé Mailgun ou de clé API Appwrite côté navigateur.

## Écran de chargement et transitions

- Un seul écran : logo Karbonn centré, horloge locale et barre de progression bleue avec halo lumineux en bas (`loader.js` + `.loader*` dans `style.css`). Les rubans de verre ne sont plus utilisés par les pages (`glass-ribbons.js` reste importé par `kaleidoscope.js`).
- Chaque page (index, services, connexion, études de cas) contient dans `<head>` un script inline qui crée `window.karbonnLoader` (`ready`, `resolve`, `leave(href, libellé)`) et pose `html.is-ptx`, plus le même balisage `.loader` juste après `<body>`. À reproduire sur toute nouvelle page.
- Au départ, le loader recouvre la page avant navigation ; `@view-transition` garde l'image jusqu'à la première image de la page suivante. À l'arrivée, la barre avance jusqu'à 92 %, attend `load` et les polices (avec délai de secours), atteint 100 %, puis le loader s'efface.
- La progression utilise `transform: scaleX`, le halo suit la barre ; les fondus utilisent Web Animations. Aucune dépendance Three.js/WebGL pour le loader.
- `script.js`, `services.js`, `cases.js` attendent `karbonnLoader.ready`. Navigation : `karbonnLoader.leave(href, libellé)`.
- Continuité : `sessionStorage["karbonn:transition"]` signale une transition pour raccourcir le chargement d'arrivée. Mouvement réduit : pas de loader. Sécurité : le script inline retire l'écran au bout de 8 s si `loader.js` ne se charge pas.

## Demande de devis (page Services)

- Bouton « Demander un devis » → modale `.svc-request` (email obligatoire, téléphone facultatif, champ piège `company`).
- Fonction serveur : `functions/quote-request` (recalcule l'estimation, résumé IA Gemini si `GEMINI_API_KEY`, sinon résumé local ; email à `QUOTE_TO` (défaut hello@karbonn.fr) + accusé de réception client, via Mailgun ; variables `MAILGUN_*` identiques à login-guard).
- Elle embarque une copie de `services-engine.js` et `services-i18n.js` dans `src/shared/` : `npm test` resynchronise (et un test vérifie qu'elles sont identiques). Lancer `npm test` avant chaque déploiement.
- Textes des emails client : clés `mailAck*` dans `services-i18n.js`.

## Conventions

- 7 langues (fr, en, de, es, pt, it, zh) : tout nouveau texte doit être traduit partout.
- Couleurs via les variables CSS (`--ink`, `--paper`, `--accent`, `--accent-soft`).
