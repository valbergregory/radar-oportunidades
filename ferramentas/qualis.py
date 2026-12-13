"""Converte a planilha Qualis/CAPES (quadriênio 2021-2024, "classificações
publicadas, todas as áreas de avaliação", exportada da Plataforma Sucupira) em
arquivos JSON pequenos, um por área de avaliação ligada às áreas do Radar
(campo "capes" de config/areas.yaml; hoje são as 50 áreas).

Uso:  python ferramentas/qualis.py caminho/para/classificacoes_publicadas.xlsx

Saída: docs/qualis/<area>.json  -> {"area": "...", "quadrienio": "2021-2024",
       "revistas": [[issn, titulo, estrato], ...]}  (ordenado por estrato e título)
       docs/qualis/indice.json  -> áreas do Radar -> arquivos e nomes das áreas CAPES
A planilha original NÃO vai para o repositório (3,7 MB); só os JSON gerados.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import openpyxl
import yaml

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
from radar import grandes_areas  # noqa: E402  (mesma ordem de grupos do site)
SAIDA = RAIZ / "docs" / "qualis"

# Área do Radar -> áreas de avaliação da CAPES: campo "capes" de config/areas.yaml.
def areas_do_radar():
    cfg = yaml.safe_load((RAIZ / "config" / "areas.yaml").read_text(encoding="utf-8"))["areas"]
    return {slug: a for slug, a in cfg.items() if a.get("capes")}


ORDEM = ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "C"]


def arquivo(area_capes):
    t = unicodedata.normalize("NFD", area_capes).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-") + ".json"


def main(planilha):
    radar = areas_do_radar()
    ws = openpyxl.load_workbook(planilha).worksheets[0]
    capes = {a for x in radar.values() for a in x["capes"]}
    por_area = {a: {} for a in capes}
    for issn, titulo, area, estrato in ws.iter_rows(min_row=2, values_only=True):
        area = (area or "").strip()
        if area in por_area and issn and estrato:
            por_area[area][issn.strip()] = [issn.strip(), " ".join(str(titulo).split()), estrato.strip()]
    SAIDA.mkdir(parents=True, exist_ok=True)
    for area, revistas in por_area.items():
        lista = sorted(revistas.values(), key=lambda r: (ORDEM.index(r[2]) if r[2] in ORDEM else 99, r[1]))
        (SAIDA / arquivo(area)).write_text(json.dumps(
            {"area": area, "quadrienio": "2021-2024", "revistas": lista}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8")
        print(f"{len(lista):6} {area}")
    faltam = capes - {a for a in por_area if por_area[a]}
    if faltam:
        sys.exit(f"Áreas CAPES de config/areas.yaml sem revistas na planilha (nome diferente?): {sorted(faltam)}")
    indice = {r: [{"area": a.strip(), "arquivo": arquivo(a)} for a in x["capes"]] for r, x in radar.items()}
    nomes = {r: x["nome"] for r, x in radar.items()}
    grandes = grandes_areas(radar)
    (SAIDA / "indice.json").write_text(json.dumps({"quadrienio": "2021-2024", "areas": indice, "nomes": nomes,
                                                   "grandes_areas": grandes},
                                                  ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
