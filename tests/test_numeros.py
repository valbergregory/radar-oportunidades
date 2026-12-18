"""docs/numeros.json: os números batem com o dados.json e não têm dado de usuário."""
import json
import tempfile
import unittest
from pathlib import Path

import radar


class Numeros(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        base = Path(self.pasta.name)
        self.antigos = radar.DB, radar.DOCS
        radar.DB, radar.DOCS = base / "radar.db", base / "docs"
        radar.DOCS.mkdir()
        self.con = radar.abrir_db()
        for i, (mes, fonte) in enumerate([("2026-11-20", "A"), ("2026-12-01", "A"), ("2026-12-10", "B")]):
            self.con.execute("INSERT INTO oportunidades (id, fonte, titulo, link, coletado_em) VALUES (?,?,?,?,?)",
                             (str(i), fonte, "t", "https://x/" + str(i), mes))
        self.con.execute("INSERT INTO fontes (nome, falhas, lida_em, erro) VALUES ('A', 0, '2026-12-15T09:00:00+00:00', NULL)")
        self.con.execute("INSERT INTO fontes (nome, falhas, lida_em, erro) VALUES ('B', 1, '2026-12-15T09:00:00+00:00', 'sem conexão')")
        itens = [
            {"id": "1", "tipo": "bolsa", "areas": ["computacao"], "alcance": "estadual", "uf": "SP", "publico": ["mestrado"], "prazo": "2027-01-10"},
            {"id": "2", "tipo": "bolsa", "areas": ["geral"], "alcance": "nacional", "uf": None, "publico": [], "prazo": None},
            {"id": "3", "tipo": "evento", "areas": ["historia", "computacao"], "alcance": "internacional", "uf": None,
             "publico": ["mestrado", "doutorado"], "prazo": "2027-02-01"},
        ]
        (radar.DOCS / "dados.json").write_text(json.dumps({"itens": itens}), encoding="utf-8")
        self.areas = {"computacao": {"nome": "Computação", "grande_area": "Ciências Exatas e da Terra", "termos": []},
                      "historia": {"nome": "História", "grande_area": "Ciências Humanas", "termos": []}}

    def tearDown(self):
        self.con.close()
        radar.DB, radar.DOCS = self.antigos
        self.pasta.cleanup()

    def test_contagens(self):
        fontes = [{"nome": "A"}, {"nome": "B"}, {"nome": "C", "ativa": False}]
        n = radar.gerar_numeros(self.con, fontes, self.areas)
        salvo = json.loads((radar.DOCS / "numeros.json").read_text(encoding="utf-8"))
        self.assertEqual(n, salvo)
        self.assertEqual((n["abertas"], n["com_prazo"], n["todas_as_areas"]), (3, 2, 1))
        self.assertEqual(n["por_grande_area"], {"Ciências Exatas e da Terra": 2, "Ciências Humanas": 1})
        self.assertEqual(n["por_tipo"], {"bolsa": 2, "evento": 1})
        self.assertEqual(n["por_uf"], {"SP": 1})
        self.assertEqual(n["por_publico"], {"mestrado": 2, "doutorado": 1})
        self.assertEqual(n["fontes"], {"cadastradas": 3, "ativas": 2, "lidas_na_ultima_coleta": 1})
        self.assertEqual((n["registradas"], n["registradas_por_mes"]), (3, {"2026-11": 1, "2026-12": 2}))

    def test_sem_dado_de_usuario(self):
        n = radar.gerar_numeros(self.con, [{"nome": "A"}], self.areas)
        texto = json.dumps(n).lower()
        for proibido in ("email", "uid", "usuario", "nome_completo"):
            self.assertNotIn(proibido, texto)


if __name__ == "__main__":
    unittest.main()
