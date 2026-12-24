"""G1: cobertura por área (abertas, registradas no período e fontes) e as
palavras-chave novas das áreas fracas (sem rede).
Rodar com: python -m unittest discover -s tests"""
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import radar  # noqa: E402

AREAS = radar.juntar_termos(yaml.safe_load((radar.RAIZ / "config" / "areas.yaml").read_text(encoding="utf-8"))["areas"])


class Cobertura(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.db_original, radar.DB = radar.DB, Path(self.pasta.name) / "radar.db"

    def tearDown(self):
        radar.DB = self.db_original
        self.pasta.cleanup()

    def inserir(self, con, id_, fonte, areas, dias_atras=0):
        coletado = (radar.HOJE - radar.dt.timedelta(days=dias_atras)).isoformat()
        con.execute("INSERT INTO oportunidades (id,fonte,titulo,link,contexto,tipo,areas,prazo,coletado_em) "
                    "VALUES (?,?,?,?,'','evento',?,NULL,?)",
                    (id_, fonte, "Item " + id_, "https://x.invalid/" + id_, json.dumps(areas), coletado))
        con.commit()

    def test_conta_abertas_registradas_e_fontes_por_area(self):
        con = radar.abrir_db()
        self.inserir(con, "a1", "ABEn", ["enfermagem"])
        self.inserir(con, "a2", "Fiocruz", ["enfermagem", "saude-coletiva"])
        self.inserir(con, "a3", "ABEn", ["enfermagem"], dias_atras=200)  # fora do período
        publicados = [{"areas": ["enfermagem"]}, {"areas": ["geral"]}]
        linhas = {c["area"]: c for c in radar.cobertura(con, AREAS, publicados)}
        self.assertEqual(len(linhas), len(AREAS), "uma linha por área")
        self.assertEqual((linhas["enfermagem"]["abertas"], linhas["enfermagem"]["registradas"], linhas["enfermagem"]["fontes"]),
                         (1, 2, 2))
        self.assertEqual(linhas["saude-coletiva"]["fontes"], 1)
        self.assertEqual(linhas["turismo"], dict(linhas["turismo"], abertas=0, registradas=0, fontes=0))
        self.assertEqual(linhas["enfermagem"]["grande_area"], "Ciências da Saúde")

    def test_comando_mostra_as_areas_sem_fonte(self):
        con = radar.abrir_db()
        self.inserir(con, "b1", "ABEn", ["enfermagem"])
        saida = io.StringIO()
        with redirect_stdout(saida):
            radar.mostrar_cobertura(radar.cobertura(con, AREAS, []))
        texto = saida.getvalue()
        self.assertIn("sem nenhuma fonte", texto)
        self.assertIn("Turismo", texto.split("sem nenhuma fonte")[1])
        self.assertNotIn("Enfermagem", texto.split("sem nenhuma fonte")[1])


class PalavrasNovas(unittest.TestCase):
    def area(self, titulo):
        return radar.classificar_areas(radar.norm(titulo), AREAS)

    def test_titulos_que_ficavam_sem_area(self):
        self.assertIn("geociencias", self.area("Pesquisa em Minerais Críticos no Ames National Laboratory"))
        self.assertIn("biologia", self.area("Chamada Transnacional Conjunta Biodiversa+ (BiodivConnect) 2025-2026"))
        self.assertIn("letras-linguistica", self.area("Chamadas FALE ISF para instrutores de cursos de língua estrangeira"))
        self.assertIn("medicina", self.area("Programa de pesquisa em ciências biomédicas"))

    def test_chamada_geral_continua_geral(self):
        self.assertEqual(self.area("Prêmio CAPES de Tese"), ["geral"])
