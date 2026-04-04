/**
 * map.js – Rechenzentrum-Standortanalyse Deutschland
 *
 * Karte wird vollständig aus dieser Datei initialisiert; alle Daten werden
 * asynchron aus data/ nachgeladen (kein monolithisches HTML mehr).
 *
 * Mercator-Fix: Tile-Renderer projiziert jede Gitterkante exakt einmal pro
 * Kachel; benachbarte Zellen teilen identische vorberechnete Pixelwerte
 * → keine 1-Pixel-Lücken mehr durch inkonsistente floor/ceil-Rundung.
 */

"use strict";

// ── Globaler Zustand ──────────────────────────────────────────────────────────
let MAP;
let CELLS, LAT_EDGES, LON_EDGES, KRS_NAMES, CELL_MAP;
let DCS, DECAY, W, W_DEF;
const PROT_MODES = { nationalpark:"hard", nsg:"hard", ffh:"hard", biosphere:"soft", lsg:"soft", naturpark:"off" };
const PROT_BITS  = { nationalpark:1, nsg:2, ffh:4, biosphere:8, lsg:16, naturpark:32 };
const SOFT_FACTOR = 0.3;

const opacityRef = { value: 0.68 };
const filterRef  = { value: 0.0 };

// Feature-Groups (Leaflet L.featureGroup)
const FG = {};

// Referenz zur aktiven Heatmap-Kachelebene
let heatLayer = null;
let _krsHL = null;

// ── Schicht-Konfiguration ─────────────────────────────────────────────────────
// addToMap: true  → beim Start sichtbar
// hover: true     → Hover-Highlight und Tooltip
// tooltip: Array  → Felder aus feature.properties für Tooltip
const LAYER_CFG = [
  {
    id: "deutschland", name: "🗺 Deutschland-Umriss", file: "data/deutschland.geojson",
    style: { color:"#1e3a5f", fillColor:"transparent", fillOpacity:0, opacity:0.85, weight:2.5 },
    interactive: false, addToMap: true
  },
  {
    id: "nationalpark", name: "🌿 Nationalpark (21)", file: "data/nationalpark.geojson",
    style: { color:"#1a5c38", fillColor:"#1a5c38", fillOpacity:0.5, weight:2 },
    hover: true, tooltip: ["name","kategorie"], tooltipLabels: ["Name","Kategorie"],
    addToMap: false
  },
  {
    id: "naturschutzgebiet", name: "🌲 Naturschutzgebiet (2 376)", file: "data/naturschutzgebiet.geojson",
    style: { color:"#2d6a4f", fillColor:"#2d6a4f", fillOpacity:0.5, weight:2 },
    hover: true, tooltip: ["name","kategorie"], tooltipLabels: ["Name","Kategorie"],
    addToMap: false
  },
  {
    id: "ffh", name: "🦋 FFH / Natura2000 (314)", file: "data/ffh.geojson",
    style: { color:"#52b788", fillColor:"#52b788", fillOpacity:0.5, weight:2 },
    hover: true, tooltip: ["name","kategorie"], tooltipLabels: ["Name","Kategorie"],
    addToMap: false
  },
  {
    id: "landschaftsschutz", name: "🌄 Landschaftsschutz (744)", file: "data/landschaftsschutz.geojson",
    style: { color:"#c9a84c", fillColor:"#c9a84c", fillOpacity:0.5, weight:2 },
    hover: true, tooltip: ["name","kategorie"], tooltipLabels: ["Name","Kategorie"],
    addToMap: false
  },
  {
    id: "kreise", name: "🏛 Kreisgrenzen (400)", file: "data/kreise.geojson",
    style: { color:"#475569", dashArray:"4 3", fillColor:"transparent", fillOpacity:0, opacity:0.7, weight:1.5 },
    interactive: false, addToMap: false, isKreise: true
  },
  {
    id: "industriegebiet", name: "🏗 Industriegebiet GI (58 995)", file: "data/industriegebiet.geojson",
    style: { color:"#d97706", fillColor:"#d97706", fillOpacity:0.35, opacity:0.6, weight:0.8 },
    hover: true, tooltip: ["name","flaeche"], tooltipLabels: ["Name","Flächenart"],
    addToMap: false, lazy: true
  },
  {
    id: "gewerbegebiet", name: "🏗 Gewerbegebiet GE (61 772)", file: "data/gewerbegebiet.geojson",
    style: { color:"#f59e0b", fillColor:"#f59e0b", fillOpacity:0.35, opacity:0.6, weight:0.8 },
    hover: true, tooltip: ["name","flaeche"], tooltipLabels: ["Name","Flächenart"],
    addToMap: false, lazy: true
  },
  {
    id: "brachflaeche", name: "🏗 Brachfläche (8 127)", file: "data/brachflaeche.geojson",
    style: { color:"#92400e", fillColor:"#92400e", fillOpacity:0.35, opacity:0.6, weight:0.8 },
    hover: true, tooltip: ["name","flaeche"], tooltipLabels: ["Name","Flächenart"],
    addToMap: false, lazy: true
  },
  {
    id: "leitungen_380kv", name: "⚡ 380-kV (7 346)", file: "data/leitungen_380kv.geojson",
    style: { color:"#c0392b", weight:3.5 },
    addToMap: true
  },
  {
    id: "leitungen_220kv", name: "⚡ 220-kV (3 658)", file: "data/leitungen_220kv.geojson",
    style: { color:"#8e44ad", weight:2.8 },
    addToMap: false
  },
  {
    id: "leitungen_110kv", name: "⚡ 110-kV (42 973)", file: "data/leitungen_110kv.geojson",
    style: { color:"#2980b9", weight:2.4 },
    addToMap: false, lazy: true
  },
  {
    id: "umspannwerke_380kv", name: "🔴 Umspannwerke ≥380 kV (600)", file: "data/umspannwerke_380kv.geojson",
    pointStyle: { color:"#c0392b", fillColor:"#c0392b", fillOpacity:0.8, radius:4, weight:1.2 },
    tooltip: ["name","operator","voltage_max_kv","n_parts"],
    tooltipLabels: ["Name","Betreiber","Max. Spannung (kV)","OSM-Objekte"],
    isPoint: true, addToMap: true
  },
  {
    id: "umspannwerke_220kv", name: "🟣 Umspannwerke ≥220 kV (155)", file: "data/umspannwerke_220kv.geojson",
    pointStyle: { color:"#8e44ad", fillColor:"#8e44ad", fillOpacity:0.8, radius:4, weight:1.2 },
    tooltip: ["name","operator","voltage_max_kv","n_parts"],
    tooltipLabels: ["Name","Betreiber","Max. Spannung (kV)","OSM-Objekte"],
    isPoint: true, addToMap: false
  },
  {
    id: "umspannwerke_110kv", name: "🔵 Umspannwerke ≥110 kV (2 673)", file: "data/umspannwerke_110kv.geojson",
    pointStyle: { color:"#2980b9", fillColor:"#2980b9", fillOpacity:0.8, radius:4, weight:1.2 },
    tooltip: ["name","operator","voltage_max_kv","n_parts"],
    tooltipLabels: ["Name","Betreiber","Max. Spannung (kV)","OSM-Objekte"],
    isPoint: true, addToMap: false, lazy: true
  },
];

// ── Scoring ───────────────────────────────────────────────────────────────────
function decayScore(d_enc, key) {
  if (d_enc === null || d_enc < 0) return 0;
  const d = d_enc * 10.0;
  const cfg = DECAY[key];
  return Math.max(0, 1 - Math.pow(d / cfg.d0, cfg.p));
}

function applyProtection(score, protMask) {
  let s = score;
  for (const cat of Object.keys(PROT_BITS)) {
    const bit = PROT_BITS[cat];
    if (!(protMask & bit)) continue;
    const mode = PROT_MODES[cat];
    if (mode === "hard") return 0;
    if (mode === "soft") s *= SOFT_FACTOR;
  }
  return s;
}

function calcScore(c) {
  const s_sub  = decayScore(c[3], "sub");
  const s_380  = decayScore(c[4], "kv380");
  const s_220  = decayScore(c[5], "kv220");
  const s_110  = decayScore(c[6], "kv110");
  const s_gb   = (c[11] || 0) / 1000.0;
  const s_pop  = (c[12] || 0) / 1000.0;
  const s_lu   = (c[16] || 0) / 1000.0;
  let total = (W.sub||0)*s_sub + (W.kv380||0)*s_380 + (W.kv220||0)*s_220
            + (W.kv110||0)*s_110 + (W.gb||0)*s_gb + (W.pop||0)*s_pop + (W.lu||0)*s_lu;
  const wSum = Object.values(W).reduce((a, b) => a + b, 0);
  if (wSum > 0) total /= wSum;
  total = Math.max(0, Math.min(1, total));
  return applyProtection(total, c[13] || 0);
}

function scoreColor(s, opacity) {
  s = Math.max(0, Math.min(1, s));
  const r = s < 0.5 ? 255 : Math.round(255 * (1 - s) * 2);
  const g = s > 0.5 ? 255 : Math.round(255 * s * 2);
  return `rgba(${r},${g},60,${opacity})`;
}

function scoreLabelDE(s) {
  if (s === 0)    return { t:"Ausgeschlossen", bg:"#1e1b1b" };
  if (s < 0.20)   return { t:"Ungeeignet",    bg:"#7f0000" };
  if (s < 0.40)   return { t:"Eher schlecht", bg:"#c0392b" };
  if (s < 0.60)   return { t:"Mittel",        bg:"#e67e22" };
  if (s < 0.80)   return { t:"Gut",           bg:"#27ae60" };
  return           { t:"Sehr gut",            bg:"#1a5c38" };
}

function distKm(v) {
  if (v === null || v < 0) return "–";
  return ((v * 10) / 1000).toFixed(2).replace(".", ",") + " km";
}
function fmtScore(s) { return s.toFixed(3).replace(".", ","); }

const LU_LABELS = { 0:"Keine", 500:"Brownfield", 700:"Gewerbe (GE)", 1000:"Industrie (GI)" };
function luLabel(v) { return LU_LABELS[v] || (v > 0 ? "Gewerbe" : "Keine"); }

const PROT_NAMES = { 1:"Nationalpark", 2:"NSG", 4:"FFH", 8:"Biosphäre", 16:"LSG", 32:"Naturpark" };
function protLabel(mask) {
  if (!mask) return null;
  const found = Object.keys(PROT_NAMES).map(Number).filter(b => (mask & b) > 0).map(b => PROT_NAMES[b]);
  return found.length > 0 ? found.join(" · ") : null;
}

// ── Zell-Lookup ───────────────────────────────────────────────────────────────
function buildCellMap() {
  CELL_MAP = {};
  for (let i = 0; i < CELLS.length; i++) {
    const r = CELLS[i][0], c = CELLS[i][1];
    if (!CELL_MAP[r]) CELL_MAP[r] = {};
    CELL_MAP[r][c] = i;
  }
}

function _rowFor(lat) {
  const nr = LAT_EDGES.length - 1;
  let r = Math.max(0, Math.min(nr - 1, Math.floor((lat - LAT_EDGES[0]) / (LAT_EDGES[nr] - LAT_EDGES[0]) * nr)));
  while (r > 0 && LAT_EDGES[r] > lat) r--;
  while (r < nr - 1 && LAT_EDGES[r + 1] <= lat) r++;
  return r;
}

function _colFor(lon) {
  const nc = LON_EDGES.length - 1;
  let c = Math.max(0, Math.min(nc - 1, Math.floor((lon - LON_EDGES[0]) / (LON_EDGES[nc] - LON_EDGES[0]) * nc)));
  while (c > 0 && LON_EDGES[c] > lon) c--;
  while (c < nc - 1 && LON_EDGES[c + 1] <= lon) c++;
  return c;
}

function findCell(lat, lon) {
  const nr = LAT_EDGES.length - 1, nc = LON_EDGES.length - 1;
  if (lat < LAT_EDGES[0] || lat > LAT_EDGES[nr] || lon < LON_EDGES[0] || lon > LON_EDGES[nc]) return null;
  const rm = CELL_MAP[_rowFor(lat)];
  const ci = rm && rm[_colFor(lon)];
  return ci !== undefined ? CELLS[ci] : null;
}

function candidatesForBounds(bounds) {
  const r0 = _rowFor(bounds.getSouth()), r1 = _rowFor(bounds.getNorth());
  const c0 = _colFor(bounds.getWest()),  c1 = _colFor(bounds.getEast());
  const out = [];
  for (let r = r0; r <= r1; r++) {
    const rm = CELL_MAP[r];
    if (!rm) continue;
    for (let c = c0; c <= c1; c++) {
      if (rm[c] !== undefined) out.push(rm[c]);
    }
  }
  return out;
}

// ── Heatmap-Tile-Layer (Mercator-fix) ─────────────────────────────────────────
/**
 * Jede Gitterkante (LAT_EDGES[i], LON_EDGES[j]) wird pro Kachel genau einmal
 * mit Math.floor auf Pixel projiziert und gecacht. Dadurch teilen sich
 * benachbarte Zellen exakt denselben vorberechneten Pixelwert → keine Lücken.
 *
 * Warum der alte Code Lücken erzeugte:
 *   alt: x1=Math.floor(nw.x-ox), x2=Math.ceil(se.x-ox)
 *   Wenn project(shared_edge).x - ox = 5.0 (exakt ganzzahlig):
 *     Zelle A: x2 = ceil(5.0) = 5  → füllt bis Pixel 4
 *     Zelle B: x1 = floor(5.0) = 5 → beginnt bei Pixel 5  → Pixel 4 bleibt leer ✗
 *
 *   fix: preX[i] = Math.floor(project(LON_EDGES[i]).x - ox) → einmal berechnet,
 *        Zelle A: x2=preX[i], Zelle B: x1=preX[i] → nahtlos ✓
 */
function makeHeatLayer() {
  return L.GridLayer.extend({
    createTile(coords) {
      const tile = L.DomUtil.create("canvas", "leaflet-tile");
      const sz = this.getTileSize();
      tile.width = sz.x; tile.height = sz.y;
      const ctx = tile.getContext("2d");
      ctx.imageSmoothingEnabled = false;

      const map = this._map, z = coords.z;
      const origin = coords.scaleBy(sz);
      const ox = origin.x, oy = origin.y;

      const b = this._tileCoordsToBounds(coords);
      const padded = L.latLngBounds(
        [b.getSouth() - 0.03, b.getWest() - 0.03],
        [b.getNorth() + 0.03, b.getEast() + 0.03]
      );
      const cand = candidatesForBounds(padded);
      if (!cand.length) return tile;

      // ── Schritt 1: alle benötigten Kanten vorberechnen (Mercator-fix) ──
      // preY[rowIdx]  = Math.floor(Mercator-y für LAT_EDGES[rowIdx]  − oy)
      // preX[colIdx]  = Math.floor(Mercator-x für LON_EDGES[colIdx]  − ox)
      // Da x nur von lon und y nur von lat abhängt, ist lat=0 / lon=0 im
      // project()-Aufruf korrekt (kein Einfluss auf die andere Achse).
      const preY = {}, preX = {};
      for (const idx of cand) {
        const c = CELLS[idx];
        const r = c[0], col = c[1];
        if (preY[r]     === undefined) preY[r]     = Math.floor(map.project([LAT_EDGES[r],   0], z).y - oy);
        if (preY[r + 1] === undefined) preY[r + 1] = Math.floor(map.project([LAT_EDGES[r+1], 0], z).y - oy);
        if (preX[col]     === undefined) preX[col]     = Math.floor(map.project([0, LON_EDGES[col]],   z).x - ox);
        if (preX[col + 1] === undefined) preX[col + 1] = Math.floor(map.project([0, LON_EDGES[col+1]], z).x - ox);
      }

      // ── Schritt 2: Zellen zeichnen ──
      const filt = filterRef.value, op = opacityRef.value;
      for (const idx of cand) {
        const c = CELLS[idx];
        const s = calcScore(c);
        if (s < filt) continue;

        // Höhere Breite (r+1) → kleinerer y-Pixel (weiter oben = NW)
        const y1 = preY[c[0] + 1]; // top  (maxLat)
        const y2 = preY[c[0]];     // bottom (minLat)
        const x1 = preX[c[1]];     // left  (minLon)
        const x2 = preX[c[1] + 1]; // right (maxLon)

        // Auf Kachelgrenzen clippen
        const cx1 = Math.max(0, x1), cy1 = Math.max(0, y1);
        const cx2 = Math.min(sz.x, x2), cy2 = Math.min(sz.y, y2);
        if (cx2 <= cx1 || cy2 <= cy1) continue;

        ctx.fillStyle = scoreColor(s, op);
        ctx.fillRect(cx1, cy1, cx2 - cx1, cy2 - cy1);
      }
      return tile;
    }
  });
}

// ── Gewichte-Logik ────────────────────────────────────────────────────────────
const SLIDERS = [
  { id:"sl-w-sub", lbl:"lbl-w-sub", key:"sub"   },
  { id:"sl-w-110", lbl:"lbl-w-110", key:"kv110" },
  { id:"sl-w-220", lbl:"lbl-w-220", key:"kv220" },
  { id:"sl-w-380", lbl:"lbl-w-380", key:"kv380" },
  { id:"sl-w-gb",  lbl:"lbl-w-gb",  key:"gb"    },
  { id:"sl-w-pop", lbl:"lbl-w-pop", key:"pop"   },
  { id:"sl-w-lu",  lbl:"lbl-w-lu",  key:"lu"    },
];

function updateWeights() {
  let raw = {}, total = 0;
  SLIDERS.forEach(s => { const v = parseInt(document.getElementById(s.id).value, 10) || 0; raw[s.key] = v; total += v; });
  SLIDERS.forEach(s => {
    W[s.key] = total > 0 ? raw[s.key] / total : 1 / SLIDERS.length;
    document.getElementById(s.lbl).textContent = (total > 0 ? Math.round(W[s.key] * 100) : 0) + " %";
  });
  document.getElementById("pwr-sigma").textContent = "Σ = 100 %";
  updateStats();
  if (heatLayer) heatLayer.redraw();
}

function updateStats() {
  const vals = [];
  for (let i = 0; i < CELLS.length; i++) {
    const s = calcScore(CELLS[i]);
    if (s >= filterRef.value) vals.push(s);
  }
  if (!vals.length) {
    ["stat-min","stat-med","stat-max"].forEach(id => document.getElementById(id).textContent = "–");
    return;
  }
  vals.sort((a, b) => a - b);
  const [mn, med, mx] = [vals[0], vals[Math.floor(vals.length / 2)], vals[vals.length - 1]];
  [["stat-min",mn],["stat-med",med],["stat-max",mx]].forEach(([id, v]) => {
    const el = document.getElementById(id);
    el.textContent = fmtScore(v);
    el.style.color = scoreColor(v, 1.0);
  });
}

// ── Szenarien ─────────────────────────────────────────────────────────────────
const SCENARIOS = {
  edge:  { label:"Edge / Enterprise (1–5 MW)",  desc:"Kleine Rechenzentren nahe der Nutzer. Primär 110-kV-Anschluss, Glasfaseranbindung wichtig.", w:{sub:40,kv110:30,kv380:5,kv220:5,gb:10,pop:0,lu:10} },
  colo:  { label:"Colocation (10–50 MW)",        desc:"Mittlere Rechenzentren mit klassischem 110-kV-Anschluss. Ausgewogenes Standortprofil.",      w:{sub:42,kv110:30,kv380:23,kv220:5,gb:0,pop:0,lu:0}  },
  hyper: { label:"Hyperscale (> 100 MW)",        desc:"Großanlagen mit direktem 380-kV-Anschluss. Niedrige Bevölkerungsdichte und Industrieflächen bevorzugt.", w:{sub:25,kv110:5,kv380:35,kv220:5,gb:0,pop:15,lu:15} },
};

function applyScenario(key) {
  const sc = SCENARIOS[key];
  if (!sc) return;
  SLIDERS.forEach(s => { document.getElementById(s.id).value = sc.w[s.key] || 0; });
  updateWeights();
  const desc = document.getElementById("scenario-desc");
  if (desc) desc.textContent = sc.desc;
}

// ── Tooltip / Popup ───────────────────────────────────────────────────────────
let mx = 0, my = 0;
document.addEventListener("mousemove", e => { mx = e.clientX; my = e.clientY; });

function otherTooltipVisible() {
  const tt = document.querySelector(".leaflet-tooltip");
  if (tt && tt.offsetParent !== null) return true;
  const pp = document.querySelector(".leaflet-popup");
  return pp && pp.offsetParent !== null;
}

function tipBarHtml(label, score, color, customVal) {
  const pct = Math.round(score * 100);
  const val = customVal ?? fmtScore(score);
  return `<div class="tip-bar-row"><span class="tip-bar-lbl">${label}</span>`
       + `<div class="tip-bar-track"><div class="tip-bar-fill" style="width:${pct}%;background:${color}"></div></div>`
       + `<span class="tip-bar-val">${val}</span></div>`;
}

function barHtml(label, score, color, customVal) {
  const pct = Math.round(score * 100);
  const val = customVal ?? fmtScore(score);
  return `<div class="pwr-bar-row"><span class="pwr-bar-label">${label}</span>`
       + `<div class="pwr-bar-track"><div class="pwr-bar-fill" style="width:${pct}%;background:${color}"></div></div>`
       + `<span class="pwr-bar-val">${val}</span></div>`;
}

function showTip(c) {
  const tip = document.getElementById("pwr-tip");
  if (!tip) return;
  const s = calcScore(c), lbl = scoreLabelDE(s);
  const s_sub = decayScore(c[3],"sub"), s_380 = decayScore(c[4],"kv380");
  const s_220 = decayScore(c[5],"kv220"), s_110 = decayScore(c[6],"kv110");
  const s_gb = (c[11]||0)/1000, s_pop = (c[12]||0)/1000, s_lu = (c[16]||0)/1000;
  const pl = protLabel(c[13]||0);
  tip.innerHTML =
    `<div class="tip-score"><span>${fmtScore(s)}</span>`
    + `<span class="tip-score-label" style="background:${lbl.bg}">${lbl.t}</span></div>`
    + tipBarHtml("HV-Sub", s_sub, "#f59e0b")
    + tipBarHtml("380-kV", s_380, "#c0392b")
    + tipBarHtml("220-kV", s_220, "#8e44ad")
    + tipBarHtml("110-kV", s_110, "#2980b9")
    + tipBarHtml("Gigabit", s_gb, "#06b6d4", ((c[15]||0)/10).toFixed(1).replace(".",",")+" %")
    + tipBarHtml("Pop.inv.", s_pop, "#64748b", (c[14]||0).toLocaleString("de-DE")+" Ew/km²")
    + tipBarHtml("Gewerbe", s_lu, "#d97706", luLabel(c[16]||0))
    + `<div class="tip-dist-row">`
    + `<span>HV-Sub <span class="tip-dist-val">${distKm(c[3])}</span></span>`
    + `<span>380-kV <span class="tip-dist-val">${distKm(c[4])}</span></span>`
    + `<span>110-kV <span class="tip-dist-val">${distKm(c[6])}</span></span>`
    + `</div>`
    + (pl ? `<div style="margin-top:5px;padding:3px 7px;border-radius:5px;background:rgba(127,0,0,0.3);color:#fca5a5;font-size:10px;font-weight:700">🌿 ${pl}</div>` : "")
    + ((c[17] && KRS_NAMES[c[17]]) ? `<div style="margin-top:4px;font-size:10px;color:#64748b">📍 ${KRS_NAMES[c[17]]}</div>` : "");
  const tw = 240, th = 280;
  let lx = mx + 18, ly = my - 10;
  if (lx + tw > window.innerWidth - 10) lx = mx - tw - 12;
  if (ly + th > window.innerHeight - 10) ly = window.innerHeight - th - 10;
  tip.style.left = lx + "px"; tip.style.top = ly + "px"; tip.style.display = "block";
}

function buildCellPopupHtml(c) {
  const s = calcScore(c), lbl = scoreLabelDE(s);
  const s_sub = decayScore(c[3],"sub"), s_380 = decayScore(c[4],"kv380");
  const s_220 = decayScore(c[5],"kv220"), s_110 = decayScore(c[6],"kv110");
  const s_gb = (c[11]||0)/1000, s_pop = (c[12]||0)/1000, s_lu = (c[16]||0)/1000;
  const pl = protLabel(c[13]||0);
  return `<div style="font-family:-apple-system,sans-serif;min-width:250px;padding:2px 0">`
    + `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">`
    + `<span style="font-size:26px;font-weight:900;color:#111">${fmtScore(s)}</span>`
    + `<span style="background:${lbl.bg};color:#fff;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:700">${lbl.t}</span></div>`
    + `<div style="border-top:1px solid #e2e8f0;padding-top:8px;margin-bottom:6px">`
    + barHtml("HV-Sub", s_sub, "#f59e0b", distKm(c[3]))
    + barHtml("380-kV", s_380, "#c0392b", distKm(c[4]))
    + barHtml("220-kV", s_220, "#8e44ad", distKm(c[5]))
    + barHtml("110-kV", s_110, "#2980b9", distKm(c[6]))
    + `</div><div style="border-top:1px solid #e2e8f0;padding-top:6px">`
    + barHtml("Gigabit", s_gb, "#06b6d4", ((c[15]||0)/10).toFixed(1).replace(".",",")+" %")
    + barHtml("Pop.inv.", s_pop, "#64748b", (c[14]||0).toLocaleString("de-DE")+" Ew/km²")
    + barHtml("Gewerbe", s_lu, "#d97706", luLabel(c[16]||0))
    + `</div>`
    + (pl ? `<div style="margin-top:8px;padding:4px 10px;border-radius:6px;background:#fee2e2;color:#991b1b;font-size:11px;font-weight:700">🌿 ${pl}</div>` : "")
    + ((c[17] && KRS_NAMES[c[17]]) ? `<div style="margin-top:6px;font-size:11px;color:#64748b">📍 ${KRS_NAMES[c[17]]}</div>` : "")
    + `</div>`;
}

// ── Kreise-Highlight ──────────────────────────────────────────────────────────
const KRS_STYLE_NORMAL = { color:"#475569", weight:1.5, opacity:0.7, dashArray:"4 3", fillOpacity:0 };
const KRS_STYLE_HL     = { color:"#3b82f6", weight:3,   opacity:1.0, fillColor:"rgba(59,130,246,0.12)", fillOpacity:0.12, dashArray:"" };

function highlightKreis(name) {
  const fg = FG.kreise;
  if (!fg) return;
  if (_krsHL) { try { _krsHL.setStyle(KRS_STYLE_NORMAL); } catch(e) {} _krsHL = null; }
  if (!name) return;
  fg.eachLayer(l => {
    if (l.feature?.properties?.GEN === name) { l.setStyle(KRS_STYLE_HL); _krsHL = l; }
  });
}
function resetKreisHL() {
  if (_krsHL) { try { _krsHL.setStyle(KRS_STYLE_NORMAL); } catch(e) {} _krsHL = null; }
}

// ── DC-Sidebar ────────────────────────────────────────────────────────────────
function dcBadgeColor(cls) {
  return cls >= 5 ? "#2563eb" : cls >= 4 ? "#7c3aed" : cls >= 3 ? "#d97706" : cls >= 2 ? "#dc2626" : "#64748b";
}

function renderDcSidebar() {
  const qEl   = document.getElementById("dc-q");
  const sEl   = document.getElementById("dc-sort");
  const list  = document.getElementById("dc-list");
  const kpiEl = document.getElementById("dc-kpi-n");
  if (!list) return;

  function apply() {
    const q = (qEl?.value || "").trim().toLowerCase();
    let out = (DCS || []).filter(d => !q || (d.name + " " + d.mw_label).toLowerCase().includes(q));
    const mode = sEl?.value || "mw_desc";
    out.sort((a, b) => {
      const n = (x, fb) => (x == null) ? fb : x;
      if (mode === "mw_desc")    return (b.mw_class - a.mw_class) || (n(b.score,-1) - n(a.score,-1));
      if (mode === "score_desc") return (n(b.score,-1) - n(a.score,-1)) || (b.mw_class - a.mw_class);
      if (mode === "dsub_asc")   return n(a.dsub_km,9999) - n(b.dsub_km,9999);
      if (mode === "d380_asc")   return n(a.d380_km,9999) - n(b.d380_km,9999);
      if (mode === "name_asc")   return String(a.name).localeCompare(String(b.name));
      return 0;
    });
    if (kpiEl) kpiEl.textContent = String(out.length);
    list.innerHTML = "";
    out.forEach(d => {
      const row = document.createElement("div");
      row.className = "dc-row";
      const pct = d.score != null ? Math.round(d.score * 100) : 0;
      const bc = dcBadgeColor(d.mw_class);
      row.innerHTML =
        `<span class="dc-badge" style="background:${bc}">${d.mw_label||"n/a"}</span>`
        + `<div style="flex:1;min-width:0"><div class="dc-name">${d.name||"Rechenzentrum"}</div>`
        + `<div class="dc-meta">Score <b style="color:#e2e8f0">${d.score!=null?String(d.score).replace(".",","):"–"}</b>`
        + ` · HV-Sub <b>${d.dsub_km!=null?String(d.dsub_km).replace(".",",")+" km":"–"}</b></div>`
        + `<div class="dc-score-bar"><div class="dc-score-fill" style="width:${pct}%"></div></div></div>`;
      row.addEventListener("click", () => {
        MAP.setView([d.lat, d.lon], Math.max(MAP.getZoom(), 10), { animate: true });
        const ping = L.circleMarker([d.lat, d.lon], { radius:14, weight:2, color:"#3b82f6", fillOpacity:0, opacity:0.9 });
        ping.addTo(MAP);
        setTimeout(() => { try { MAP.removeLayer(ping); } catch(e) {} }, 800);
      });
      list.appendChild(row);
    });
  }
  qEl?.addEventListener("input", apply);
  sEl?.addEventListener("change", apply);
  apply();
}

// ── DC-Marker auf der Karte ───────────────────────────────────────────────────
function buildDcPopupHtml(d) {
  const bc = dcBadgeColor(d.mw_class);
  const label = scoreLabelDE(d.score ?? 0);
  const pct = Math.round((d.score ?? 0) * 100);
  return `<div style="font-family:-apple-system,sans-serif;font-size:12px;min-width:240px">`
    + `<b style="font-size:14px">${d.name}</b><br>`
    + `<span style="background:${bc};color:#fff;padding:2px 8px;border-radius:10px;font-size:11px">${d.mw_label}</span><br><br>`
    + `<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">`
    + `<span style="font-size:10px;color:#555;width:80px">MCDA Score</span>`
    + `<div style="flex:1;height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden">`
    + `<div style="width:${pct}%;height:100%;background:${label.bg};border-radius:3px"></div></div>`
    + `<b style="min-width:35px;text-align:right">${d.score?.toFixed(3)??'–'}</b></div>`
    + `<div style="border-top:1px solid #e2e8f0;padding-top:6px;font-size:11px">`
    + `🏭 HV-Sub: <b>${d.dsub_km!=null?String(d.dsub_km).replace(".",",")+' km':'–'}</b> &nbsp; `
    + `⚡ 380-kV: <b>${d.d380_km!=null?String(d.d380_km).replace(".",",")+' km':'–'}</b></div></div>`;
}

function addDcMarkers() {
  const fg = FG.rechenzentren;
  (DCS || []).forEach(d => {
    const radius = d.mw_class >= 5 ? 12 : d.mw_class >= 4 ? 10 : d.mw_class >= 3 ? 7 : 5;
    const color  = dcBadgeColor(d.mw_class);
    const m = L.circleMarker([d.lat, d.lon], {
      radius, color:"#0d1b2a", weight:1.5, fillColor:color, fillOpacity:0.92
    });
    m.bindPopup(buildDcPopupHtml(d), { maxWidth: 300 });
    m.bindTooltip(`<b>${d.name}</b> · ${d.mw_label} · Score ${d.score?.toFixed(3)??"–"}`, { sticky: true });
    m.addTo(fg);
  });
}

// ── GeoJSON-Layer laden ───────────────────────────────────────────────────────
function makeTooltipFn(fields, labels) {
  return layer => {
    const props = layer.feature?.properties || {};
    const rows = fields.map((f, i) => {
      const v = props[f];
      const display = v == null ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return `<tr><th>${labels[i]}</th><td>${display}</td></tr>`;
    }).join("");
    const div = L.DomUtil.create("div");
    div.innerHTML = `<table>${rows}</table>`;
    return div;
  };
}

function makeGeoJsonLayer(cfg, data) {
  const opts = {};

  if (cfg.interactive === false) {
    opts.interactive = false;
  }

  if (cfg.style) {
    opts.style = () => cfg.style;
  }

  if (cfg.isPoint && cfg.pointStyle) {
    opts.pointToLayer = (feature, latlng) => L.circleMarker(latlng, { ...cfg.pointStyle });
  }

  if (cfg.hover) {
    opts.onEachFeature = (feature, layer) => {
      layer.on({
        mouseover: e => { if (typeof e.target.setStyle === "function") e.target.setStyle({ ...cfg.style, fillOpacity: (cfg.style.fillOpacity || 0.5) * 2, weight: (cfg.style.weight || 1) * 1.5 }); },
        mouseout:  e => { if (typeof e.target.setStyle === "function") gj.resetStyle(e.target); },
      });
    };
  }

  const gj = L.geoJson(data, opts);

  if (cfg.tooltip && cfg.tooltipLabels) {
    gj.bindTooltip(makeTooltipFn(cfg.tooltip, cfg.tooltipLabels), {
      sticky: true, className: "foliumtooltip"
    });
  }

  return gj;
}

// Lädt eine GeoJSON-Datei und fügt den Layer zur Feature-Group hinzu
async function loadLayer(cfg) {
  if (cfg._loaded) return;
  cfg._loaded = true;
  try {
    const resp = await fetch(cfg.file);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const gj = makeGeoJsonLayer(cfg, data);
    gj.addTo(FG[cfg.id]);
  } catch (e) {
    console.error(`Layer '${cfg.id}' konnte nicht geladen werden:`, e);
  }
}

// ── Karte initialisieren ──────────────────────────────────────────────────────
function initMap() {
  MAP = L.map("map", {
    center: [51.2, 10.5],
    zoom: 6,
    preferCanvas: true,
    zoomControl: true,
  });

  L.control.scale({ imperial: false }).addTo(MAP);

  // ── Basis-Kacheln ──
  const baseLayers = {
    "🗺 TopPlus Grau (BKG, Standard)": L.tileLayer(
      "https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web_light_grau/default/WEBMERCATOR/{z}/{y}/{x}.png",
      { attribution:"&copy; <a href='https://www.bkg.bund.de'>BKG</a>", maxZoom:18 }
    ),
    "🗺 CARTO Voyager (OSM)": L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
      { attribution:"&copy; <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a> &copy; <a href='https://carto.com/'>CARTO</a>", subdomains:"abcd", maxZoom:19 }
    ),
    "🛰 Satellit (Esri)": L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution:"Tiles &copy; Esri &mdash; Source: Esri, Maxar, GeoEye", maxZoom:19 }
    ),
  };
  baseLayers["🗺 TopPlus Grau (BKG, Standard)"].addTo(MAP);

  // ── Heatmap-FeatureGroup (Platzhalter für Tile-Layer) ──
  FG.heatmap = L.featureGroup().addTo(MAP);

  // ── Feature-Groups für alle Overlay-Layer anlegen ──
  LAYER_CFG.forEach(cfg => { FG[cfg.id] = L.featureGroup(); });
  FG.rechenzentren = L.featureGroup();

  // ── Heatmap-Kachelebene ──
  const HeatClass = makeHeatLayer();
  heatLayer = new HeatClass({
    pane: (() => {
      if (!MAP.getPane("heatPane")) {
        MAP.createPane("heatPane");
        MAP.getPane("heatPane").style.zIndex = 350;
        MAP.getPane("heatPane").style.pointerEvents = "none";
      }
      return "heatPane";
    })(),
    tileSize: 256,
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 6,
  });
  heatLayer.addTo(MAP);

  FG.heatmap.on("add",    () => { if (!MAP.hasLayer(heatLayer)) heatLayer.addTo(MAP); });
  FG.heatmap.on("remove", () => { if (MAP.hasLayer(heatLayer))  MAP.removeLayer(heatLayer); });

  // ── Overlay-Layer-Control ──
  const overlays = {
    "🌡️ Suitability-Raster":               FG.heatmap,
    "🗺 Deutschland-Umriss":               FG.deutschland,
    "🌿 Nationalpark (21)":                FG.nationalpark,
    "🌲 Naturschutzgebiet (2 376)":        FG.naturschutzgebiet,
    "🦋 FFH / Natura2000 (314)":           FG.ffh,
    "🌄 Landschaftsschutz (744)":          FG.landschaftsschutz,
    "🏛 Kreisgrenzen (400)":               FG.kreise,
    "🏗 Industriegebiet GI (58 995)":      FG.industriegebiet,
    "🏗 Gewerbegebiet GE (61 772)":        FG.gewerbegebiet,
    "🏗 Brachfläche (8 127)":              FG.brachflaeche,
    "⚡ 380-kV (7 346)":                   FG.leitungen_380kv,
    "⚡ 220-kV (3 658)":                   FG.leitungen_220kv,
    "⚡ 110-kV (42 973)":                  FG.leitungen_110kv,
    "🔴 Umspannwerke ≥380 kV (600)":       FG.umspannwerke_380kv,
    "🟣 Umspannwerke ≥220 kV (155)":       FG.umspannwerke_220kv,
    "🔵 Umspannwerke ≥110 kV (2 673)":     FG.umspannwerke_110kv,
    "🏢 Rechenzentren (123)":              FG.rechenzentren,
  };

  L.control.layers(baseLayers, overlays, { position:"topleft", collapsed:true }).addTo(MAP);

  // Initiale Layer sichtbar schalten
  [FG.heatmap, FG.deutschland, FG.leitungen_380kv, FG.umspannwerke_380kv, FG.rechenzentren]
    .forEach(fg => fg.addTo(MAP));

  // DC immer ganz oben halten
  MAP.on("overlayadd", () => {
    if (MAP.hasLayer(FG.rechenzentren)) { FG.rechenzentren.remove(); FG.rechenzentren.addTo(MAP); }
  });

  // Lazy-Loading beim Einschalten eines Layers
  MAP.on("overlayadd", e => {
    const cfg = LAYER_CFG.find(c => FG[c.id] === e.layer);
    if (cfg) loadLayer(cfg);
  });

  // ── Karten-Events für Tooltip / Popup ──
  MAP.on("mousemove", e => {
    const tip = document.getElementById("pwr-tip");
    if (!tip || !MAP.hasLayer(heatLayer)) { if (tip) tip.style.display = "none"; return; }
    if (otherTooltipVisible()) { tip.style.display = "none"; return; }
    const c = findCell(e.latlng.lat, e.latlng.lng);
    if (!c) { tip.style.display = "none"; resetKreisHL(); return; }
    showTip(c);
    if (MAP.hasLayer(FG.kreise)) {
      highlightKreis(c[17] && KRS_NAMES[c[17]] ? KRS_NAMES[c[17]] : "");
    } else {
      resetKreisHL();
    }
  });
  MAP.on("mouseout", () => {
    const tip = document.getElementById("pwr-tip");
    if (tip) tip.style.display = "none";
    resetKreisHL();
  });
  MAP.on("click", e => {
    if (!MAP.hasLayer(heatLayer)) return;
    const c = findCell(e.latlng.lat, e.latlng.lng);
    if (!c) return;
    L.popup({ maxWidth:340 }).setLatLng(e.latlng).setContent(buildCellPopupHtml(c)).openOn(MAP);
  });
}

// ── UI-Events verdrahten ──────────────────────────────────────────────────────
function bindUI() {
  // Szenario-Select
  const scSel = document.getElementById("sl-scenario");
  scSel?.addEventListener("change", function () {
    if (this.value !== "custom") applyScenario(this.value);
    else { const d = document.getElementById("scenario-desc"); if (d) d.textContent = ""; }
  });

  // Slider → "Benutzerdefiniert"
  function onSliderChange() {
    const sel = document.getElementById("sl-scenario");
    if (sel) sel.value = "custom";
    const d = document.getElementById("scenario-desc"); if (d) d.textContent = "";
    updateWeights();
  }
  SLIDERS.forEach(s => document.getElementById(s.id)?.addEventListener("input", onSliderChange));

  // Deckkraft
  const slOp = document.getElementById("sl-op"), lbOp = document.getElementById("lbl-op");
  slOp?.addEventListener("input", function () {
    opacityRef.value = parseInt(this.value, 10) / 100;
    lbOp.textContent = this.value + " %";
    heatLayer?.redraw();
  });

  // Min-Score-Filter
  const slF = document.getElementById("sl-filter"), lbF = document.getElementById("lbl-filter");
  slF?.addEventListener("input", function () {
    filterRef.value = parseInt(this.value, 10) / 100;
    lbF.textContent = filterRef.value.toFixed(2).replace(".", ",");
    updateStats();
    heatLayer?.redraw();
  });

  // Reset-Button
  window.pwrReset = () => {
    SLIDERS.forEach(s => { document.getElementById(s.id).value = Math.round((W_DEF[s.key]||0) * 100); });
    const sel = document.getElementById("sl-scenario"); if (sel) sel.value = "colo";
    updateWeights();
    const d = document.getElementById("scenario-desc"); if (d) d.textContent = SCENARIOS.colo.desc;
  };

  // Panel-Toggle
  window.pwrTog = () => {
    const p = document.getElementById("pwr-panel"), t = document.getElementById("pwr-tog");
    if (!p || !t) return;
    p.classList.toggle("collapsed");
    t.textContent = p.classList.contains("collapsed") ? "+" : "−";
  };

  // DC-Sidebar
  window.dcSbToggle = () => document.getElementById("dc-sb")?.classList.toggle("open");
  window.dcSbClose  = () => document.getElementById("dc-sb")?.classList.remove("open");

  // Schutzgebiet-Modi
  window.setProtMode = (cat, mode, btn) => {
    PROT_MODES[cat] = mode;
    const row = document.getElementById("prot-row-" + cat);
    if (row) row.querySelectorAll(".prot-btn").forEach(b => b.className = "prot-btn");
    btn.className = "prot-btn active-" + mode;
    updateStats();
    heatLayer?.redraw();
  };
}

// ── Geocoding (Nominatim) ─────────────────────────────────────────────────────
function bindGeocoding() {
  const input   = document.getElementById("geocode-input");
  const clear   = document.getElementById("geocode-clear");
  const results = document.getElementById("geocode-results");
  if (!input) return;

  let geoMarker = null, geoTimer = null;

  function hideResults() { if (results) results.style.display = "none"; }
  function removeMarker() { if (geoMarker) { try { MAP.removeLayer(geoMarker); } catch(e) {} geoMarker = null; } }

  function fmtAddr(item) {
    const a = item.address || {};
    const street = a.road || a.pedestrian || a.footway || "";
    const hn = a.house_number || "";
    const pc = a.postcode || "", city = a.city || a.town || a.village || a.municipality || a.county || "";
    const parts = [];
    if (street) parts.push(hn ? `${street} ${hn}` : street);
    else parts.push(item.display_name.split(",")[0] || "");
    if (pc || city) parts.push(pc ? `${pc} ${city}` : city);
    return parts.join(", ");
  }

  function geocodeSearch() {
    const q = input.value.trim();
    if (!q) { hideResults(); return; }
    const url = "https://nominatim.openstreetmap.org/search?format=json&countrycodes=de"
      + "&limit=5&addressdetails=1&dedupe=1&viewbox=5.87,47.27,15.04,55.06&bounded=0"
      + "&q=" + encodeURIComponent(q);
    fetch(url, { headers: { "Accept-Language":"de" } })
      .then(r => r.json())
      .then(items => {
        results.innerHTML = "";
        if (!items.length) {
          results.innerHTML = `<div class="geo-no-result">Keine Ergebnisse</div>`;
          results.style.display = "block"; return;
        }
        items.forEach(item => {
          const div = document.createElement("div");
          div.className = "geo-item";
          div.textContent = fmtAddr(item);
          div.addEventListener("click", () => {
            const lat = parseFloat(item.lat), lon = parseFloat(item.lon);
            input.value = fmtAddr(item);
            clear.style.display = "inline";
            hideResults();
            removeMarker();
            geoMarker = L.marker([lat, lon]).addTo(MAP)
              .bindPopup(`<b>${fmtAddr(item)}</b>`, { autoClose:false }).openPopup();
            MAP.setView([lat, lon], 13, { animate:true });
          });
          results.appendChild(div);
        });
        results.style.display = "block";
      }).catch(() => hideResults());
  }

  input.addEventListener("input", () => {
    clear.style.display = input.value ? "inline" : "none";
    clearTimeout(geoTimer);
    if (!input.value.trim()) { hideResults(); return; }
    geoTimer = setTimeout(geocodeSearch, 400);
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(geoTimer); geocodeSearch(); }
  });
  clear.addEventListener("click", () => {
    input.value = ""; clear.style.display = "none"; hideResults(); removeMarker();
  });
  document.addEventListener("click", e => {
    if (!input.contains(e.target) && !results.contains(e.target) && e.target !== clear) hideResults();
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────
async function boot() {
  const overlay = document.getElementById("load-overlay");
  const loadMsg = document.getElementById("load-msg");

  function setMsg(txt) { if (loadMsg) loadMsg.textContent = txt; }

  try {
    // 1. Scoring-Daten laden (cells.json, ~6 MB – wird für Heatmap benötigt)
    setMsg("Lade Rasterdaten …");
    const resp = await fetch("data/cells.json");
    if (!resp.ok) throw new Error(`cells.json: HTTP ${resp.status}`);
    const bundle = await resp.json();

    CELLS      = bundle.cells;
    LAT_EDGES  = bundle.lat_edges;
    LON_EDGES  = bundle.lon_edges;
    KRS_NAMES  = bundle.krs_names;
    DCS        = bundle.dcs;
    DECAY      = bundle.decay;
    W_DEF      = bundle.w_default;
    W          = { ...W_DEF };
    buildCellMap();

    setMsg("Initialisiere Karte …");
    initMap();
    bindUI();
    bindGeocoding();

    // 2. Nicht-lazy Layer parallel laden (Deutschland, Kreise, 380kV, Umspannwerke)
    setMsg("Lade Kartenlayer …");
    const eagerLayers = LAYER_CFG.filter(c => !c.lazy);
    await Promise.all(eagerLayers.map(loadLayer));

    // DC-Marker setzen (aus DCS-Daten, kein GeoJSON-Fetch nötig)
    addDcMarkers();
    renderDcSidebar();

    // Gewichte-Anzeige initialisieren
    updateWeights();
    applyScenario("colo");

    // Overlay ausblenden
    if (overlay) { overlay.classList.add("hidden"); setTimeout(() => overlay.remove(), 500); }

    // Leaflet-Größe neu berechnen (nötig wenn Panel initial sichtbar ist)
    setTimeout(() => MAP.invalidateSize(true), 250);

    console.log("[OK] MCDA v4 boot –", CELLS.length, "Zellen,", DCS.length, "RZ");

  } catch (err) {
    setMsg("Fehler: " + err.message + " – Bitte lokalen Webserver starten (python -m http.server)");
    console.error(err);
  }
}

document.addEventListener("DOMContentLoaded", boot);
