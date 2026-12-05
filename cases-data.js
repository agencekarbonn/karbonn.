/* Études de cas : données des projets.
   CONTENU D'EXEMPLE — remplacer par les vrais projets (noms, textes, chiffres).
   Les visuels sont générés par cases-art.js ; pour utiliser de vraies images, renseigner `images`
   (8 URLs : 6 pour la grappe du globe, dans l'ordre de TILE_LAYOUT, puis 2 pour la vitrine). */

/* Disposition d'une grappe de 6 visuels (unités : hauteur d'un visuel = 1). Partagée par le globe et la page projet. */
export const TILE_GAP = 0.06;
export const TILE_LAYOUT = [
  { x: 0, y: 0, w: 1.6, h: 1 },
  { x: 1.66, y: 0, w: 1, h: 1 },
  { x: 2.72, y: 0, w: 1.2, h: 1 },
  { x: 0, y: 1.06, w: 1, h: 1 },
  { x: 1.06, y: 1.06, w: 1.3, h: 1 },
  { x: 2.42, y: 1.06, w: 1.5, h: 1 },
];
export const CLUSTER_W = 3.92;
export const CLUSTER_H = 2.06;

/* Visuels de la vitrine (bas de la page projet) : proportions */
export const SHOWCASE_LAYOUT = [{ w: 2.2, h: 1 }, { w: 1, h: 1.25 }];

export const PROJECTS = [
  {
    slug: "karbonn",
    name: "Karbonn.",
    year: 2026,
    sector: "communication",
    services: ["web", "uiux", "branding"],
    palette: { bg: "#F2F2F2", ink: "#000", accent: "#0C04FF", soft: "#CDF2FF", deep: "#000" },
    mark: "drop",
    product: "bottle",
    tiles: ["poster", "photo", "palette", "laptop", "pattern", "phone"],
    showcase: ["type", "photo"],
    stats: [{ value: "+38 %", key: "csStatConv" }, { value: "1,2 s", key: "csStatSpeed" }, { value: "×2,4", key: "csStatSales" }],
  },
  {
    slug: "karbonn",
    name: "Karbonn.",
    year: 2026,
    sector: "communication",
    services: ["web", "uiux", "branding"],
    palette: { bg: "#F2F2F2", ink: "#000", accent: "#0C04FF", soft: "#CDF2FF", deep: "#000" },
    mark: "drop",
    product: "bottle",
    tiles: ["poster", "photo", "palette", "laptop", "pattern", "phone"],
    showcase: ["type", "photo"],
    stats: [{ value: "+38 %", key: "csStatConv" }, { value: "1,2 s", key: "csStatSpeed" }, { value: "×2,4", key: "csStatSales" }],
  },
];
