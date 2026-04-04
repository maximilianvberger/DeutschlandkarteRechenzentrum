"""
export_data.py
==============
Extrahiert alle eingebetteten Daten aus der monolithischen index.html und schreibt
sie als eigenständige JSON- / GeoJSON-Dateien in den Ordner data/.

Ausführen (einmalig):
    python export_data.py

Erzeugte Dateien:
    data/cells.json              – Rastergitter-Daten (CELLS, LAT_EDGES, LON_EDGES,
                                   KRS_NAMES, DCS, DECAY, W_DEFAULT)
    data/deutschland.geojson     – Landesumriss
    data/nationalpark.geojson    – Nationalparks
    data/naturschutzgebiet.geojson
    data/ffh.geojson             – FFH / Natura2000
    data/landschaftsschutz.geojson
    data/kreise.geojson          – Kreisgrenzen (400 Kreise)
    data/industriegebiet.geojson – Industriegebiete (GI)
    data/gewerbegebiet.geojson   – Gewerbegebiete (GE)
    data/brachflaeche.geojson    – Brachflächen
    data/leitungen_380kv.geojson
    data/leitungen_220kv.geojson
    data/leitungen_110kv.geojson
    data/umspannwerke_380kv.geojson
    data/umspannwerke_220kv.geojson
    data/umspannwerke_110kv.geojson
"""

import json
import os
import re
import sys

SRC = os.path.join(os.path.dirname(__file__), "index.html")
DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
os.makedirs(DATA_DIR, exist_ok=True)

print(f"Lese {SRC} ...")
with open(SRC, "r", encoding="utf-8") as fh:
    raw = fh.read()

lines = raw.split("\n")
print(f"  {len(lines)} Zeilen, {len(raw)/1024/1024:.1f} MB")


# ── Hilfsfunktion: JSON-Wert am Zeilenanfang extrahieren ─────────────────────
def extract_js_value(line: str, prefix: str) -> str:
    """Gibt alles nach 'prefix' bis zum abschliessenden ';' zurück."""
    idx = line.find(prefix)
    if idx == -1:
        return ""
    return line[idx + len(prefix):].rstrip().rstrip(";")


def parse_json_from_line(line: str, prefix: str):
    val = extract_js_value(line, prefix)
    if not val:
        return None
    return json.loads(val)


# ── 1. Scalar / Array-Daten aus dem Custom-Script-Block ──────────────────────
print("\nExtrahiere Scalar-Daten ...")

cells = lat_edges = lon_edges = krs_names = None
dcs = decay = w_default = None

for i, line in enumerate(lines):
    stripped = line.strip()
    if stripped.startswith("var CELLS=") and cells is None:
        cells = json.loads(stripped[len("var CELLS="):].rstrip(";"))
        print(f"  CELLS: {len(cells)} Zellen (Zeile {i+1})")

    elif stripped.startswith("var LAT_EDGES=") and lat_edges is None:
        lat_edges = json.loads(stripped[len("var LAT_EDGES="):].rstrip(";"))
        print(f"  LAT_EDGES: {len(lat_edges)} Einträge (Zeile {i+1})")

    elif stripped.startswith("var LON_EDGES=") and lon_edges is None:
        lon_edges = json.loads(stripped[len("var LON_EDGES="):].rstrip(";"))
        print(f"  LON_EDGES: {len(lon_edges)} Einträge (Zeile {i+1})")

    elif stripped.startswith("var KRS_NAMES=") and krs_names is None:
        krs_names = json.loads(stripped[len("var KRS_NAMES="):].rstrip(";"))
        print(f"  KRS_NAMES: {len(krs_names)} Einträge (Zeile {i+1})")

    elif "window.__DCS" in line and dcs is None:
        m = re.search(r"window\.__DCS\s*=\s*(\[.*\]);", line)
        if m:
            dcs = json.loads(m.group(1))
            print(f"  DCS: {len(dcs)} Rechenzentren (Zeile {i+1})")

    elif "window.__DECAY" in line and decay is None:
        m = re.search(r"window\.__DECAY\s*=\s*(\{.*?\});", line)
        if m:
            decay = json.loads(m.group(1))
            print(f"  DECAY: {list(decay.keys())} (Zeile {i+1})")

    elif "window.__W_DEFAULT" in line and w_default is None:
        m = re.search(r"window\.__W_DEFAULT\s*=\s*(\{.*?\});", line)
        if m:
            w_default = json.loads(m.group(1))
            print(f"  W_DEFAULT: {w_default} (Zeile {i+1})")

# Zellen-Daten zusammenfassen
cells_bundle = {
    "cells": cells,
    "lat_edges": lat_edges,
    "lon_edges": lon_edges,
    "krs_names": krs_names,
    "dcs": dcs,
    "decay": decay,
    "w_default": w_default,
}
out_path = os.path.join(DATA_DIR, "cells.json")
print(f"\nSchreibe {out_path} ...")
with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(cells_bundle, fh, separators=(",", ":"), ensure_ascii=False)
size = os.path.getsize(out_path) / 1024 / 1024
print(f"  → {size:.1f} MB")


# ── 2. GeoJSON-Layer ──────────────────────────────────────────────────────────
# Mapping: (Zeilennummer der _add()-Zeile) → Ausgabedateiname
# Zeilennummern (1-basiert) aus der Analyse:
LAYER_MAP = {
    1476:  "deutschland.geojson",
    1533:  "nationalpark.geojson",
    1622:  "naturschutzgebiet.geojson",
    1711:  "ffh.geojson",
    1800:  "landschaftsschutz.geojson",
    1873:  "kreise.geojson",
    1927:  "industriegebiet.geojson",
    2016:  "gewerbegebiet.geojson",
    2105:  "brachflaeche.geojson",
    2194:  "leitungen_380kv.geojson",
    2321:  "leitungen_220kv.geojson",
    2445:  "leitungen_110kv.geojson",
    2576:  "umspannwerke_380kv.geojson",
    2675:  "umspannwerke_220kv.geojson",
    2771:  "umspannwerke_110kv.geojson",
}

print("\nExtrahiere GeoJSON-Layer ...")
for lineno, filename in LAYER_MAP.items():
    line = lines[lineno - 1]  # 0-basiert
    # Finde den Beginn des JSON-Arguments: geo_json_XYZ_add({...})
    m = re.search(r"_add\((\{.*)", line)
    if not m:
        print(f"  WARNUNG: Zeile {lineno} – kein _add()-Aufruf gefunden")
        continue

    json_str = m.group(1).rstrip().rstrip(")")  # schließende ) entfernen
    # Letztes Semikolon entfernen, falls vorhanden
    if json_str.endswith(";"):
        json_str = json_str[:-1]

    out_path = os.path.join(DATA_DIR, filename)
    print(f"  Zeile {lineno:5d}: {filename} ({len(line)//1024} KB) ...", end=" ", flush=True)
    try:
        # Validiere durch Parse und schreibe kompakt
        data = json.loads(json_str)
        with open(out_path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, separators=(",", ":"), ensure_ascii=False)
        size = os.path.getsize(out_path) / 1024 / 1024
        feat = len(data.get("features", []))
        print(f"OK  ({feat} Features, {size:.1f} MB)")
    except json.JSONDecodeError as e:
        print(f"FEHLER: {e}")
        sys.exit(1)

print("\nFertig! Alle Dateien wurden in data/ geschrieben.")
print("Starte nun einen lokalen Webserver, z.B.:")
print("    python -m http.server 8080")
print("Dann im Browser: http://localhost:8080/")
