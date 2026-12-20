"""F5: ficha do edital (taxa, isenção, duração), histórico de prazos e o mesmo
edital com títulos parecidos em duas fontes (sem rede).
Rodar com: python -m unittest discover -s tests"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import radar  # noqa: E402

NACIONAL = {"nome": "CNPq", "uf": "", "alcance": "nacional", "idioma": "pt"}


def ficha(texto, tipo="bolsa"):
    return radar.ficha_do_texto(radar.norm(texto), tipo)


class Ficha(unittest.TestCase):
    def test_taxa_isencao_e_duracao(self):
        self.assertEqual(ficha("A taxa de inscrição é de R$ 80,00, paga por GRU. Haverá isenção da taxa para "
                               "inscritos no CadÚnico. A bolsa terá vigência de até 24 (vinte e quatro) meses."),
                         {"taxa": "R$ 80,00", "isencao": True, "duracao": "até 24 meses"})

    def test_inscricao_gratuita_sem_isencao(self):
        self.assertEqual(ficha("As inscrições são gratuitas. Pedido de isencao não se aplica.", "evento"),
                         {"taxa": "gratuita"})
        self.assertEqual(ficha("Registration is free of charge.", "evento"), {"taxa": "gratuita"})

    def test_duracao_so_para_bolsa_fomento_pos_e_estagio(self):
        texto = "O projeto terá duração de 36 meses."
        self.assertEqual(ficha(texto, "fomento"), {"duracao": "36 meses"})
        self.assertIsNone(ficha(texto, "evento"))
        self.assertEqual(ficha("Prazo de execução: 1 ano.", "fomento"), {"duracao": "1 ano"})

    def test_vigencia_do_edital_nao_e_duracao(self):
        self.assertIsNone(ficha("A vigência deste edital é de 12 meses, prorrogável."))

    def test_taxa_nao_pega_valor_da_bolsa(self):
        self.assertIsNone(ficha("Bolsa mensal de R$ 2.100,00. Inscrições pelo SIGAA."))


class Banco(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.db_original, radar.DB = radar.DB, Path(self.pasta.name) / "radar.db"
        self.detalhar, self.sleep = radar.detalhar, radar.time.sleep
        radar.time.sleep = lambda s: None

    def tearDown(self):
        radar.DB, radar.detalhar, radar.time.sleep = self.db_original, self.detalhar, self.sleep
        self.pasta.cleanup()

    def inserir(self, con, id_, titulo, prazo, detalhe, lido_em, prazos_anteriores=None):
        con.execute("INSERT INTO oportunidades (id,fonte,titulo,link,contexto,tipo,areas,prazo,coletado_em,detalhe,"
                    "lido_em,alcance,idioma,prazos_anteriores) VALUES (?,'CNPq',?,?,'','bolsa','[\"geral\"]',?,?,?,?,"
                    "'nacional','pt',?)",
                    (id_, titulo, "https://x.invalid/" + id_, prazo, radar.HOJE.isoformat(), detalhe, lido_em,
                     prazos_anteriores))
        con.commit()

    def dia(self, n):
        return (radar.HOJE + radar.dt.timedelta(days=n)).isoformat()

    def br(self, iso):
        return radar.dt.date.fromisoformat(iso).strftime("%d/%m/%Y")

    def test_perto_do_prazo_relida_guarda_a_prorrogacao(self):
        con = radar.abrir_db()
        self.inserir(con, "6666666666666666", "Chamada D", self.dia(3), radar.VERSAO_LEITURA, "2000-01-01")
        radar.detalhar = lambda link, plone=False: {
            "texto": "Inscrições prorrogadas até " + self.br(self.dia(20)) + ". Taxa de inscrição: R$ 50,00", "documentos": []}
        radar.enriquecer(con, {}, [NACIONAL])
        l = con.execute("SELECT * FROM oportunidades").fetchone()
        self.assertEqual(l["prazo"], self.dia(20))
        self.assertTrue(l["alterado_em"])
        self.assertEqual(json.loads(l["prazos_anteriores"]), [{"prazo": self.dia(3), "ate": radar.HOJE.isoformat()}])
        self.assertEqual(json.loads(l["ficha"]), {"taxa": "R$ 50,00"})

    def test_releitura_nao_troca_por_data_anterior_nem_apaga_o_prazo(self):
        con = radar.abrir_db()
        self.inserir(con, "7777777777777777", "Chamada E", self.dia(4), radar.VERSAO_LEITURA, "2000-01-01")
        self.inserir(con, "8888888888888888", "Chamada F", self.dia(2), radar.VERSAO_LEITURA, "2000-01-01")
        textos = {"7777777777777777": "Resultado previsto para " + self.br(self.dia(1)), "8888888888888888": "Sem datas."}
        radar.detalhar = lambda link, plone=False: {"texto": textos[link.rsplit("/", 1)[1]], "documentos": []}
        radar.enriquecer(con, {}, [NACIONAL])
        l = {r["id"][0]: r for r in con.execute("SELECT * FROM oportunidades")}
        self.assertEqual((l["7"]["prazo"], l["7"]["prazos_anteriores"], l["7"]["alterado_em"]), (self.dia(4), None, None))
        self.assertEqual((l["8"]["prazo"], l["8"]["prazos_anteriores"]), (self.dia(2), None))

    def test_longe_do_prazo_nao_e_relida(self):
        con = radar.abrir_db()
        self.inserir(con, "9999999999999999", "Chamada G", self.dia(30), radar.VERSAO_LEITURA, "2000-01-01")
        radar.detalhar = lambda link, plone=False: self.fail("não deveria abrir a página")
        radar.enriquecer(con, {}, [NACIONAL])

    def test_listagem_com_prazo_mais_tarde_prorroga(self):
        con = radar.abrir_db()
        self.inserir(con, "aaaaaaaaaaaaaaaa", "Chamada H", self.dia(10), radar.VERSAO_LEITURA, radar.HOJE.isoformat())
        self.assertFalse(radar.prorrogar(con, "aaaaaaaaaaaaaaaa", self.dia(5), "CNPq"), "data anterior não troca")
        self.assertTrue(radar.prorrogar(con, "aaaaaaaaaaaaaaaa", self.dia(15), "CNPq"))
        l = con.execute("SELECT * FROM oportunidades").fetchone()
        self.assertEqual((l["prazo"], json.loads(l["prazos_anteriores"])[0]["prazo"]), (self.dia(15), self.dia(10)))

    def test_retificacao_com_prazo_novo_vale_o_mais_tarde(self):
        con = radar.abrir_db()
        self.inserir(con, "bbbbbbbbbbbbbbbb", "Chamada CNPq 10/2026", self.dia(10), radar.VERSAO_LEITURA, radar.HOJE.isoformat())
        self.inserir(con, "cccccccccccccccc", "Chamada CNPq 10/2026 - Retificação", self.dia(25), radar.VERSAO_LEITURA,
                     radar.HOJE.isoformat())
        [item] = radar.abertas(con)
        self.assertEqual(item["titulo"], "Chamada CNPq 10/2026")
        self.assertEqual(item["prazo"], self.dia(25))
        self.assertEqual([a["prazo"] for a in item["prazos_anteriores"]], [self.dia(10)])

    def test_mesmo_titulo_com_outro_link_e_outro_edital(self):
        con = radar.abrir_db()
        self.inserir(con, "eeeeeeeeeeeeeeee", "Bolsa de PD em Biologia Molecular", self.dia(12), radar.VERSAO_LEITURA,
                     radar.HOJE.isoformat())
        self.inserir(con, "ffffffffffffffff", "Bolsa de PD em Biologia Molecular", self.dia(34), radar.VERSAO_LEITURA,
                     radar.HOJE.isoformat())
        radar.marcar_retificacao(con, {"fonte": "CNPq", "titulo": "Bolsa de PD em Biologia Molecular"})
        itens = radar.abertas(con)
        self.assertEqual(sorted(i["prazo"] for i in itens), [self.dia(12), self.dia(34)], "as duas bolsas aparecem")
        self.assertTrue(all(not i["prazos_anteriores"] and not i["alterado_em"] for i in itens), "sem falso \"prorrogado\"")

    def test_repasse_nao_prorroga_o_edital_da_origem(self):
        con = radar.abrir_db()
        self.inserir(con, "1212121212121212", "Chamada CNPq 35/2026", self.dia(10), radar.VERSAO_LEITURA, radar.HOJE.isoformat())
        self.assertFalse(radar.prorrogar(con, "1212121212121212", self.dia(90), "Unicamp Grant Office"))
        self.assertEqual(con.execute("SELECT prazo FROM oportunidades").fetchone()["prazo"], self.dia(10))

    def test_dados_json_leva_ficha_e_historico(self):
        con = radar.abrir_db()
        self.inserir(con, "dddddddddddddddd", "Chamada I", self.dia(10), radar.VERSAO_LEITURA, radar.HOJE.isoformat(),
                     json.dumps([{"prazo": self.dia(1), "ate": radar.HOJE.isoformat()}]))
        con.execute("UPDATE oportunidades SET ficha=?", (json.dumps({"taxa": "gratuita"}),))
        con.commit()
        docs, original = Path(self.pasta.name) / "docs", radar.DOCS
        radar.DOCS = docs
        try:
            radar.gerar_site(radar.abertas(con), {})
        finally:
            radar.DOCS = original
        item = json.loads((docs / "dados.json").read_text(encoding="utf-8"))["itens"][0]
        self.assertEqual(item["ficha"], {"taxa": "gratuita"})
        self.assertEqual(item["prazos_anteriores"][0]["prazo"], self.dia(1))

    def test_emprego_aparece_como_selecao_enquanto_a_secao_esta_em_breve(self):
        con = radar.abrir_db()
        self.inserir(con, "eeeeeeeeeeeeeeee", "Seleção de pesquisador extensionista", self.dia(10), radar.VERSAO_LEITURA,
                     radar.HOJE.isoformat())
        con.execute("UPDATE oportunidades SET tipo='emprego'")
        con.commit()
        docs, original = Path(self.pasta.name) / "docs", radar.DOCS
        radar.DOCS = docs
        try:
            radar.gerar_site(radar.abertas(con), {})
        finally:
            radar.DOCS = original
        item = json.loads((docs / "dados.json").read_text(encoding="utf-8"))["itens"][0]
        self.assertEqual(item["tipo"], "concurso-vaga")
        self.assertEqual(con.execute("SELECT tipo FROM oportunidades").fetchone()["tipo"], "emprego", "o banco guarda o tipo lido")


class TitulosParecidos(unittest.TestCase):
    base = {"divulgado_por": None, "manual": 0, "prazo": "2026-12-31"}

    def test_mesma_bolsa_em_duas_fontes_vira_um_item(self):
        itens = radar.juntar_fontes([
            dict(self.base, fonte="FAPESP (oportunidades)", link="https://fapesp.br/oportunidades/1",
                 titulo="Bolsa de PD em Liderança Empresarial e Governança das Mudanças Climáticas na FGV EAESP"),
            dict(self.base, fonte="ANPAD", link="https://anpad.org.br/noticia/2",
                 titulo="FGV EAESP abre seleção para bolsa de pós-doutorado em Liderança Empresarial e "
                        "Governança das Mudanças Climáticas"),
        ])
        self.assertEqual(len(itens), 1)
        self.assertEqual(itens[0]["divulgadores"], ["FAPESP (oportunidades)", "ANPAD"])

    def test_prazo_diferente_ou_mesma_fonte_nao_junta(self):
        a = dict(self.base, fonte="CNPq", link="https://a.invalid/1",
                 titulo="Chamada Universal de Apoio à Pesquisa em Ciências Humanas e Sociais Aplicadas")
        b = dict(a, fonte="FAPEAL", link="https://b.invalid/2", prazo="2027-02-01")
        c = dict(a, link="https://a.invalid/3")
        self.assertEqual(len(radar.juntar_fontes([a, b])), 2)
        self.assertEqual(len(radar.juntar_fontes([a, c])), 2)

    def test_poucas_palavras_em_comum_nao_junta(self):
        a = dict(self.base, fonte="CNPq", link="https://a.invalid/1", titulo="Bolsas de Mestrado em Física")
        b = dict(self.base, fonte="CAPES", link="https://b.invalid/2", titulo="Bolsas de Mestrado em Química")
        self.assertEqual(len(radar.juntar_fontes([a, b])), 2)


if __name__ == "__main__":
    unittest.main()
