"""Genera el paquete geográfico de ATLAS V2 (datos públicos, se versiona con la app).

Lo corre solo quien mantiene la app; el usuario final nunca lo necesita.
Convierte los polígonos de colonias (CDMX) y municipios (Edomex) en celdas H3 res 9 compactadas,
para que el navegador asigne zona/alcaldía/colonia con una búsqueda en tabla, sin punto-en-polígono.

    python tools/build_geo.py   (requiere geopandas y h3; lee los polígonos oficiales de colonias, alcaldías y municipios)
"""
import json
import unicodedata
from pathlib import Path

import geopandas as gpd
import h3
from shapely.geometry import mapping

HERE = Path(__file__).resolve().parent
REF = HERE.parent.parent / "atlas" / "pipeline" / "ref"
OUT = HERE.parent / "public" / "geo"
RES = 9
norm = lambda s: unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper().strip()


def cells(geom):
    out = set()
    for g in getattr(geom, "geoms", [geom]):
        out |= set(h3.geo_to_cells(mapping(g), RES))
    return out


def simplify(gdf, tol, props):
    g = gdf.copy()
    g["geometry"] = g.geometry.simplify(tol, preserve_topology=True)
    d = json.loads(g[props + ["geometry"]].to_json())
    for f in d["features"]:                      # 5 decimales (~1 m) bastan para dibujar
        f.pop("id", None)
        f["geometry"] = json.loads(json.dumps(f["geometry"]), parse_float=lambda x: round(float(x), 5))
    return d


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    alc = gpd.read_file(REF / "cdmx_alcaldias.json").to_crs(4326)
    col = gpd.read_file(REF / "cdmx_colonias.json").to_crs(4326)
    mun = gpd.read_file(REF / "edomex_municipios.json").to_crs(4326)
    col["geometry"] = col.buffer(0)

    alcaldias = [dict(nombre=r.NOMGEO, clave=r.CVEGEO) for r in alc.itertuples()]
    alc_norm = {norm(a["nombre"]): i for i, a in enumerate(alcaldias)}

    seen = set()
    colonias = []
    for r in col.itertuples():
        cs = cells(r.geometry) - seen           # una celda pertenece a la primera colonia que la cubre (igual que V1)
        seen |= cs
        colonias.append(dict(nombre=r.NOMUT.title(), alcaldia=alc_norm.get(norm(r.NOMDT)), clave=r.CVEUT,
                             cells=sorted(h3.compact_cells(list(cs)))))
    municipios = []
    for r in mun.itertuples():
        cs = cells(r.geometry) - seen
        municipios.append(dict(nombre=r.NOMGEO, clave=r.CVEGEO, cells=sorted(h3.compact_cells(list(cs)))))

    # Estaciones Ecobici (GBFS público): sirven para detectar viajes en bici que Google etiqueta como autobús
    import urllib.request
    st = json.load(urllib.request.urlopen("https://gbfs.mex.lyftbikes.com/gbfs/en/station_information.json"))["data"]["stations"]
    ecobici = [[round(x["lat"], 5), round(x["lon"], 5)] for x in st]
    pack = dict(res=RES, alcaldias=alcaldias, colonias=colonias, municipios=municipios, ecobici=ecobici)
    (OUT / "index.json").write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")))

    alc["area_id"] = range(len(alc))
    mun["mun_id"] = range(len(mun))
    col["col_id"] = range(len(col))
    for name, gdf, tol, props in [("alcaldias", alc, 0.0003, ["area_id", "NOMGEO"]),
                                  ("municipios", mun, 0.0008, ["mun_id", "NOMGEO"]),
                                  ("colonias", col, 0.0001, ["col_id", "NOMUT"])]:
        (OUT / f"{name}.geojson").write_text(json.dumps(simplify(gdf, tol, props), ensure_ascii=False,
                                                        separators=(",", ":")))
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
