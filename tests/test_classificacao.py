"""Alcance, idioma, tipos novos, migração do banco e alterado_em (sem rede).
Rodar com: python -m unittest discover -s tests"""
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import radar  # noqa: E402

CLASSIF = radar.carregar_classificacao()
NACIONAL = {"nome": "CNPq", "uf": "", "alcance": "nacional", "idioma": "pt"}
ESTADUAL = {"nome": "FAPEAL", "uf": "AL", "alcance": "estadual", "idioma": "pt"}


class Alcance(unittest.TestCase):
    def alc(self, titulo, fonte=NACIONAL):
        return radar.alcance_do_item(radar.norm(titulo), fonte, CLASSIF)

    def test_internacional_por_pais_agencia_ou_palavra(self):
        for t in ["Chamada CNPq Cooperação Brasil-Suécia", "Chamada Pública MCTI/CNPq/ANR Nº 32/2026",
                  "Bolsas para doutorandos na Alemanha DAAD/Confap", "Doutorado-sanduíche no exterior",
                  "Cooperação bilateral com a França", "Programa de bolsas estrangeiras"]:
            self.assertEqual(self.alc(t), "internacional", t)

    def test_fonte_estadual_tambem_vira_internacional(self):
        self.assertEqual(self.alc("Chamada transnacional conjunta", ESTADUAL), "internacional")

    def test_sem_termo_fica_o_alcance_da_fonte(self):
        self.assertEqual(self.alc("Bolsas de Produtividade do CNPq"), "nacional")
        self.assertEqual(self.alc("Edital Centelha 3 Alagoas", ESTADUAL), "estadual")
        # palavra dentro de outra não conta ("eua" em "museuana", "india" em "indiano" conta só como início)
        self.assertEqual(self.alc("Museu de arte e cultura"), "nacional")

    def test_trechos_ignorados_nao_tornam_internacional(self):
        # Chamada CNPq ARC: eventos realizados no Brasil, de qualquer abrangência
        arc = ("Apoiar a realização no Brasil de eventos de grande porte, de abrangência mundial, "
               "internacional ou nacional, relacionados a ciência")
        self.assertEqual(self.alc(arc), "nacional")
        # menu do gov.br, com quebras de linha e espaços entre as palavras
        self.assertEqual(self.alc("Bolsas no País e no\n   Exterior  Cartão Bolsista no Exterior"), "nacional")
        # o resto do texto ainda conta
        self.assertEqual(self.alc(arc + ". Cooperação com a França"), "internacional")


class Idioma(unittest.TestCase):
    def test_ingles_espanhol_e_padrao(self):
        en = "Call for applications: the research fellowship program is open to researchers from the region and the deadline for submissions"
        es = "Convocatoria de becas para la investigación: las inscripciones del programa con el plazo de la convocatoria por los"
        pt = "Chamada para inscrições do programa de bolsas da fundação com os prazos e as regras para os candidatos"
        self.assertEqual(radar.detectar_idioma(radar.norm(en), "pt", CLASSIF), "en")
        self.assertEqual(radar.detectar_idioma(radar.norm(es), "pt", CLASSIF), "es")
        self.assertEqual(radar.detectar_idioma(radar.norm(pt), "en", CLASSIF), "pt")

    def test_pouco_texto_fica_o_padrao_da_fonte(self):
        self.assertEqual(radar.detectar_idioma(radar.norm("Call for papers"), "pt", CLASSIF), "pt")
        self.assertEqual(radar.detectar_idioma("", "es", CLASSIF), "es")
        self.assertEqual(radar.detectar_idioma("", "xx", CLASSIF), "pt")


class Tipos(unittest.TestCase):
    def confere(self, titulo, tipo):
        self.assertEqual(radar.classificar_tipo(radar.norm(titulo)), tipo, titulo)

    def test_estagio_emprego_e_concurso(self):
        self.confere("Seleção de estagiários em TI", "estagio")
        self.confere("Programa Trainee 2027", "estagio")
        self.confere("Jovem Aprendiz - inscrições abertas", "estagio")
        self.confere("Vaga para analista de dados (CLT)", "emprego")
        self.confere("Contratação de desenvolvedor", "emprego")
        self.confere("Concurso público para professor", "concurso-vaga")
        self.confere("Processo Seletivo Simplificado – Professor Substituto", "concurso-vaga")
        self.confere("Vagas para mestrado em economia", "pos-graduacao")
        self.confere("Edital com vagas de bolsa de iniciação científica", "bolsa")


class TiposSemana6(unittest.TestCase):
    def test_coloquio_e_evento(self):
        tipo = lambda t: radar.classificar_tipo(radar.norm(t), None)
        self.assertEqual(tipo("Chamada para comunicações - Colóquio Pablo Rubén Mariconda"), "evento")

    def test_aviso_de_revista_com_issn_e_publicacao(self):
        revista = {"issn": ["2238-3824"], "tipo_padrao": "publicacao"}
        for t in ("Chamada para submissões / Call for papers - Dossiê temático da revista",
                  "CHAMADA: Aletria – seção Varia", "Chamada para o volume temático"):
            self.assertEqual(radar.tipo_do_item(radar.norm(t), revista), "publicacao", t)


class TiposEAreasDoLevantamento(unittest.TestCase):
    AREAS = radar.juntar_termos({
        "sistemas-de-informacao": {"termos": ["sistemas de informação"], "termos_extras": ["sistema de informacao"]},
        "engenharia-de-pesca": {"termos": ["pesca"], "termos_extras": ["carcinicultura", "pesca"]}})

    def test_bolsa_de_pos_e_bolsa(self):
        tipo = lambda t: radar.classificar_tipo(radar.norm(t), None)
        self.assertEqual(tipo("Edital FAPEAL 01/2026 – Bolsas de Pós-Graduação – Mestrado"), "bolsa")
        self.assertEqual(tipo("Seleção de aluno bolsista de Mestrado em Engenharia de Produção"), "bolsa")
        self.assertEqual(tipo("Processo seletivo para o Mestrado em Turismo"), "pos-graduacao")

    def test_chamadas_para_publicacao(self):
        tipo = lambda t: radar.classificar_tipo(radar.norm(t), None)
        self.assertEqual(tipo("Revista de Administração Pública – Chamada para dossiê sobre clima"), "publicacao")
        self.assertEqual(tipo("Special issue: fisheries and aquaculture – call for manuscripts"), "publicacao")
        self.assertEqual(tipo("Chamada de artigos para número temático da Revista Turismo em Análise"), "publicacao")
        # Congresso com chamada de artigos continua evento; fomento para revistas continua fomento.
        self.assertEqual(tipo("IV Congresso de Direito Tributário – Chamada de artigos"), "evento")
        self.assertEqual(tipo("Chamada CNPq – Programa Editorial: apoio a revistas científicas"), "fomento")

    def test_termos_extras_somam_sem_repetir(self):
        self.assertEqual(self.AREAS["engenharia-de-pesca"]["termos"], ["pesca", "carcinicultura"])
        self.assertEqual(radar.classificar_areas(radar.norm("Bolsista em Sistema de Informação"), self.AREAS), ["sistemas-de-informacao"])


class Marcadores(unittest.TestCase):
    def m(self, texto, tipo):
        return radar.marcadores_do_item(radar.norm(texto), tipo, CLASSIF)

    def test_evento_que_recebe_trabalhos(self):
        self.assertEqual(self.m("XXIX Encontro de Economia: submissão de trabalhos até 10/02", "evento"), ["submissao"])
        self.assertEqual(self.m("Congress 2027 - Call for Papers", "evento"), ["submissao"])

    def test_chamada_de_artigos_em_qualquer_tipo(self):
        self.assertEqual(self.m("Revista: chamada para dossiê temático sobre pesca", "fomento"), ["chamada-artigos"])

    def test_fomento_a_eventos(self):
        self.assertEqual(self.m("Chamada CNPq 34/2026 - Auxílio à Promoção de Eventos Científicos - ARC", "fomento"),
                         ["fomento-evento"])
        self.assertEqual(self.m("CAPES - Programa de Apoio a Eventos no País (PAEP)", "fomento"), ["fomento-evento"])

    def test_marcador_fora_do_tipo_nao_vale(self):
        # Num congresso, "apoio a eventos" não é edital de fomento; num edital, "envio de resumos" não é evento.
        self.assertEqual(self.m("Congresso de pesca: apoio a eventos da área", "evento"), [])
        self.assertEqual(self.m("Edital de fomento: envio de resumos do projeto", "fomento"), [])

    def test_chamada_de_artigos_em_congresso_e_recebe_trabalhos(self):
        self.assertEqual(self.m("IV Congresso Internacional de Direito Tributário – Chamada de artigos", "evento"), ["submissao"])
        self.assertEqual(self.m("Revista X – Chamada de artigos para o dossiê", "fomento"), ["chamada-artigos"])

    def test_termos_do_levantamento(self):
        self.assertEqual(self.m("Chamada de resumos – Seminário de Pesquisa do ICMBio", "evento"), ["submissao"])
        self.assertEqual(self.m("Chamada FAPEAL 07/2026 – Auxílio à organização de evento científico", "fomento"), ["fomento-evento"])
        self.assertEqual(self.m("Revista: submissão de manuscritos para número temático", "outro"), ["chamada-artigos"])

    def test_sem_termos(self):
        self.assertEqual(self.m("Bolsas de Produtividade do CNPq", "bolsa"), [])
        self.assertEqual(self.m("Arco e flecha no campus", "evento"), [])  # "arc" é palavra inteira


class Publico(unittest.TestCase):
    def p(self, texto, tipo="fomento", fonte=None):
        return radar.publico_do_item(radar.norm(texto), tipo, CLASSIF, fonte)

    def test_pelo_texto(self):
        self.assertEqual(self.p("Chamada CNPq nº 33/2026 - Bolsas de Produtividade do CNPq", "bolsa"), ["pesquisador"])
        self.assertEqual(self.p("Edital PIBIC 2027: bolsas de iniciação científica", "bolsa"), ["iniciacao-cientifica"])
        self.assertEqual(self.p("Bolsas para doutorandos na Alemanha DAAD/Confap", "bolsa"), ["doutorado"])
        self.assertEqual(self.p("Edital Probex 2027: bolsas de extensão", "bolsa"), ["extensao"])
        self.assertEqual(self.p("Seleção de técnicos-administrativos para capacitação", "fomento"), ["tecnico"])

    def test_pos_doutorado_e_pos_graduacao_nao_contam_como_doutorado_e_graduacao(self):
        self.assertEqual(self.p("Seleção para bolsa de pós-doutorado", "bolsa"), ["pos-doutorado"])
        self.assertEqual(self.p("Apoio a programas de pós-graduação", "fomento"), ["instituicao"])

    def test_tipo_soma_publico(self):
        self.assertEqual(self.p("Processo seletivo 2027 - mestrado", "pos-graduacao"), ["graduacao", "mestrado"])
        self.assertEqual(self.p("Programa de estágio 2027", "estagio"), ["graduacao"])

    def test_eventos_revistas_e_premios_sao_para_todos(self):
        self.assertEqual(self.p("Encontro de pós-graduandos e pesquisadores", "evento"), [])
        self.assertEqual(self.p("Dossiê para pesquisadores", "publicacao"), [])

    def test_publico_padrao_da_fonte_so_no_fomento_sem_publico(self):
        cnpq = {"publico_padrao": ["pesquisador"]}
        self.assertEqual(self.p("Chamada CNPq nº 34/2026 - Apoio a eventos", "fomento", cnpq), ["pesquisador"])
        self.assertEqual(self.p("Chamada CNPq - bolsas de mestrado", "bolsa", cnpq), ["mestrado"])
        self.assertEqual(self.p("Chamada CNPq - Centelha", "fomento", {}), [])


class CamposDoEdital(unittest.TestCase):
    def test_valor(self):
        self.assertEqual(radar.valor_do_texto("Bolsa mensal de R$ 2.100,00 por mês"), "R$ 2.100,00/mês")
        self.assertEqual(radar.valor_do_texto("apoio de até R$ 200 mil por projeto"), "até R$ 200 mil")
        self.assertEqual(radar.valor_do_texto("taxa de inscrição de R$ 150,00. Bolsa de R$ 700,00"), "R$ 700,00")
        self.assertIsNone(radar.valor_do_texto("inscrição gratuita, taxa de R$ 50"))
        self.assertEqual(radar.valor_do_texto("recursos de R$ 20.000.000,00, com apoio de até R$ 500 mil por projeto"),
                         "até R$ 500 mil")

    def test_objeto_curto_e_com_acentos(self):
        texto = ("1. A presente chamada tem por objetivo apoiar projetos de pesquisa científica e de inovação "
                 "em Alagoas. 2. Dos recursos.")
        self.assertEqual(radar.objeto_do_texto(texto), "Apoiar projetos de pesquisa científica e de inovação em Alagoas")
        longo = radar.objeto_do_texto("Objeto: " + "seleção de propostas de pesquisa " * 20 + ".")
        self.assertLessEqual(len(longo), 201)
        self.assertTrue(longo.endswith("…"))
        self.assertIsNone(radar.objeto_do_texto("Página sem a frase do objetivo."))

    def test_elegibilidade(self):
        t = radar.norm("O proponente deve possuir título de doutor e vínculo empregatício com instituição de ensino")
        self.assertEqual(radar.elegibilidade_do_texto(t),
                         "Exige vínculo com instituição de ensino ou pesquisa · Exige título de doutor")
        self.assertIsNone(radar.elegibilidade_do_texto("chamada aberta a todos"))

    def test_divulgado_por_e_link_direto(self):
        fapeal = {"nome": "FAPEAL", "url": "https://www.fapeal.br/editais/"}
        self.assertIsNone(radar.divulgado_por("https://www.fapeal.br/2026/11/edital-x/", fapeal))
        self.assertEqual(radar.divulgado_por("https://www.daad.de/chamada", fapeal), "FAPEAL")
        capes = {"nome": "CAPES", "url": "https://www.gov.br/capes/pt-br/editais"}
        self.assertIsNone(radar.divulgado_por("https://www.gov.br/cnpq/chamada-1", capes))
        self.assertTrue(radar.link_direto("https://www.fapeal.br/2026/11/edital-x/", fapeal))
        self.assertFalse(radar.link_direto("https://www.fapeal.br/editais", fapeal))
        self.assertFalse(radar.link_direto("https://www.fapeal.br/", fapeal))
        self.assertTrue(radar.link_direto("https://rbcc2027.com.br/", fapeal))  # site do próprio evento

    def test_descarte_e_edital_antigo(self):
        for t in ["Resultado final do Edital 10/2026", "Retificação do Edital 3/2026", "Homologação das inscrições",
                  "UFAL conquista prêmio nacional", "FAPEAL parabeniza pesquisadores premiados"]:
            self.assertTrue(radar.DESCARTE.search(radar.norm(t)), t)
        for t in ["Edital 10/2026 - Bolsas de mestrado", "Prêmio Jovem Cientista 2027: inscrições abertas"]:
            self.assertFalse(radar.DESCARTE.search(radar.norm(t)), t)
        # O ano do título vale mais que o do endereço (edital antigo republicado).
        self.assertTrue(radar.antigo("Edital Fapeal Nº5/2024 – Credenciamento de Avaliadores Ad hoc", None,
                                     "https://www.fapeal.br/2026/01/edital-5-2024/"))
        self.assertTrue(radar.antigo("Credenciamento de avaliadores", None, "https://x.br/2024/03/credenciamento/"))
        self.assertFalse(radar.antigo("Edital 5/2024", "2027-01-10", ""))

    def test_areas_pelo_texto_exige_duas_mencoes(self):
        areas = {"turismo": {"termos": ["turismo", "hospitalidade"]}, "economia": {"termos": ["economia"]}}
        texto = radar.norm("Projetos de turismo de base comunitária e hospitalidade. Rodapé: economia.")
        self.assertEqual(radar.areas_pelo_texto(texto, areas), ["turismo"])
        self.assertEqual(radar.areas_pelo_texto("nada aqui", areas), ["geral"])


class Banco(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.db_original, radar.DB = radar.DB, Path(self.pasta.name) / "radar.db"
        self.detalhar, self.sleep = radar.detalhar, radar.time.sleep
        radar.time.sleep = lambda s: None

    def tearDown(self):
        radar.DB, radar.detalhar, radar.time.sleep = self.db_original, self.detalhar, self.sleep
        self.pasta.cleanup()

    def test_migra_banco_antigo_sem_perder_dados(self):
        con = sqlite3.connect(radar.DB)
        con.execute("CREATE TABLE oportunidades (id TEXT PRIMARY KEY, fonte TEXT, titulo TEXT, link TEXT, "
                    "contexto TEXT, tipo TEXT, areas TEXT, prazo TEXT, coletado_em TEXT)")
        con.execute("INSERT INTO oportunidades VALUES ('a1b2c3d4e5f60718','FAPEAL','Bolsas DAAD na Alemanha',"
                    "'https://x.invalid','', 'bolsa','[\"geral\"]', NULL, '2026-11-01')")
        con.commit(); con.close()
        con = radar.abrir_db()
        self.assertEqual(radar.atualizar_metadados(con, [ESTADUAL]), 1)
        l = con.execute("SELECT * FROM oportunidades").fetchone()
        self.assertEqual((l["titulo"], l["uf"], l["alcance"], l["idioma"]), ("Bolsas DAAD na Alemanha", "AL", "internacional", "pt"))
        self.assertEqual(radar.atualizar_metadados(con, [ESTADUAL]), 0)  # nada a mudar na segunda vez

    def test_revista_vira_publicacao_e_ignorar_encerra(self):
        revista = {"nome": "Revista X", "issn": ["1234-5678"], "ignorar": "exclusiva", "alcance": "nacional", "idioma": "pt"}
        self.assertEqual(radar.tipo_do_item(radar.norm("Chamada de Trabalhos 2027/1"), revista), "publicacao")
        self.assertEqual(radar.tipo_do_item(radar.norm("Chamada de Trabalhos 2027/1"), {}), "fomento")
        con = radar.abrir_db()
        for id_, titulo in [("a" * 16, "Chamada de Trabalhos 2027/1"), ("b" * 16, "Submissão exclusiva de artigos aprovados")]:
            con.execute("INSERT INTO oportunidades (id,fonte,titulo,link,contexto,tipo,areas,coletado_em,encerrado) "
                        "VALUES (?, 'Revista X', ?, 'https://x.invalid', '', 'fomento', '[\"geral\"]', '2026-11-29', 0)", (id_, titulo))
        con.commit()
        radar.atualizar_metadados(con, [revista])
        l = {r["id"][0]: r for r in con.execute("SELECT id, tipo, encerrado FROM oportunidades")}
        self.assertEqual((l["a"]["tipo"], l["a"]["encerrado"]), ("publicacao", 0))
        self.assertEqual(l["b"]["encerrado"], 1)
        self.assertEqual(radar.atualizar_metadados(con, [revista]), 0)

    def inserir(self, con, id_, titulo, prazo=None, detalhe=None, lido_em=None):
        con.execute("INSERT INTO oportunidades (id,fonte,titulo,link,contexto,tipo,areas,prazo,coletado_em,detalhe,lido_em,uf,alcance,idioma) "
                    "VALUES (?, 'CNPq', ?, ?, '', 'fomento', '[\"geral\"]', ?, ?, ?, ?, NULL, 'nacional', 'pt')",
                    (id_, titulo, "https://x.invalid/" + id_, prazo, radar.HOJE.isoformat(), detalhe, lido_em))

    def test_retificacao_marca_o_grupo_como_alterado(self):
        con = radar.abrir_db()
        # Ano corrente: sem prazo, título com ano passado conta como antigo e sai da lista.
        ano = radar.HOJE.year
        self.inserir(con, "1111111111111111", f"Chamada CNPq 10/{ano}")
        self.inserir(con, "2222222222222222", f"Chamada CNPq 10/{ano} - Retificação")
        radar.marcar_retificacao(con, {"fonte": "CNPq", "titulo": f"Chamada CNPq 10/{ano} - Retificação"})
        itens = radar.abertas(con)
        self.assertEqual(len(itens), 1)
        self.assertTrue(itens[0]["alterado_em"])

    def test_prazo_alterado_na_releitura_marca_alterado_em(self):
        con = radar.abrir_db()
        futuro = (radar.HOJE.replace(year=radar.HOJE.year + 1)).isoformat()
        novo = (radar.HOJE.replace(year=radar.HOJE.year + 1, day=1)).strftime("%d/%m/%Y")
        # lido pela versão atual, sem prazo, há mais de 7 dias: será relido
        self.inserir(con, "3333333333333333", "Chamada A", None, radar.VERSAO_LEITURA, "2000-01-01")
        # lido por versão antiga: a releitura NÃO marca mudança
        self.inserir(con, "4444444444444444", "Chamada B", futuro, radar.VERSAO_LEITURA - 1, "2000-01-01")
        con.commit()
        radar.detalhar = lambda link, plone=False: {"texto": "inscrições até " + novo, "documentos": []}
        radar.enriquecer(con, {}, [NACIONAL])
        a = con.execute("SELECT * FROM oportunidades WHERE id='3333333333333333'").fetchone()
        b = con.execute("SELECT * FROM oportunidades WHERE id='4444444444444444'").fetchone()
        self.assertTrue(a["prazo"] and a["alterado_em"], "prazo apareceu numa releitura: alterado")
        self.assertIsNone(b["alterado_em"], "versão nova do leitor não conta como mudança")

    def test_dados_json_tem_os_campos_novos(self):
        con = radar.abrir_db()
        self.inserir(con, "5555555555555555", "Chamada C")
        con.commit()
        docs = Path(self.pasta.name) / "docs"
        originais = radar.DOCS, radar.RAIZ
        radar.DOCS = docs
        try:
            radar.gerar_site(radar.abertas(con), {"direito": {"nome": "Direito", "termos": ["Jurídico", "LGPD", "lgpd"]}})
        finally:
            radar.DOCS = originais[0]
        dados = json.loads((docs / "dados.json").read_text(encoding="utf-8"))
        self.assertEqual(dados["areas_termos"], {"direito": ["juridico", "lgpd"]}, "termos sem acento e sem repetição (ORCID)")
        item = dados["itens"][0]
        for campo in ("uf", "alcance", "idioma", "alterado_em", "marcadores", "publico"):
            self.assertIn(campo, item)
        self.assertEqual(item["marcadores"], [])

    def test_migracao_preenche_marcadores_pelo_titulo(self):
        con = radar.abrir_db()
        con.execute("INSERT INTO oportunidades (id, fonte, titulo, link, contexto, tipo, areas, coletado_em) "
                    "VALUES ('6666666666666666','CNPq','Auxílio à Promoção de Eventos Científicos - ARC',"
                    "'https://x.invalid/6','','fomento','[\"geral\"]','2026-11-01')")
        con.commit()
        radar.atualizar_metadados(con, [NACIONAL])
        l = con.execute("SELECT marcadores FROM oportunidades WHERE id='6666666666666666'").fetchone()
        self.assertEqual(json.loads(l["marcadores"]), ["fomento-evento"])


if __name__ == "__main__":
    unittest.main()


class AreasCapes(unittest.TestCase):
    """config/areas.yaml com as 49 áreas (todas as 50 áreas de avaliação da CAPES)."""
    import yaml as _yaml
    CFG = _yaml.safe_load((Path(__file__).resolve().parent.parent / "config" / "areas.yaml").read_text(encoding="utf-8"))
    AREAS = radar.juntar_termos(CFG["areas"])

    def test_cada_area_tem_nome_grande_area_e_capes(self):
        for slug, a in self.AREAS.items():
            self.assertTrue(a.get("nome") and a.get("termos"), slug)
            self.assertIn(a.get("grande_area"), radar.GRANDES_AREAS, slug)
            self.assertTrue(a.get("capes"), slug)
        capes = {c for a in self.AREAS.values() for c in a["capes"]}
        self.assertEqual(len(capes), 50, "as 50 áreas de avaliação têm uma área do Radar")

    def test_termos_genericos_ficam_de_fora(self):
        # Casariam com texto comum de edital ("pessoa física", "Ministério da Educação"…).
        proibidos = {"fisica", "educacao", "etica", "comunicacao", "saude", "politica", "tradução", "traducao", "gestao",
                     "medicina", "filosofia", "letras", "literatura"}
        for slug, a in self.AREAS.items():
            self.assertFalse(proibidos & {radar.norm(t) for t in a["termos"]}, slug)

    def test_textos_comuns_de_edital_nao_viram_area(self):
        for t in ["Proponente pessoa física com CPF regular", "Ministério da Educação - Edital 03/2026",
                  "Aprovação no comitê de ética em pesquisa", "Assessoria de comunicação da universidade",
                  "Apoio à publicação e tradução de artigo científico",
                  "Bolsa na Faculdade de Medicina de Ribeirão Preto para técnico de laboratório",
                  "Supervisão na Faculdade de Filosofia, Letras e Ciências Humanas da USP",
                  "Plano de trabalho com revisão de literatura e análise de dados",
                  "Congreso latinoamericano: sus recursos y desafíos"]:
            self.assertEqual(radar.classificar_areas(radar.norm(t), self.AREAS), ["geral"], t)

    def test_areas_novas_sao_reconhecidas(self):
        c = lambda t: radar.classificar_areas(radar.norm(t), self.AREAS)
        self.assertIn("medicina", c("Residência médica em cardiologia 2027"))
        self.assertIn("letras-linguistica", c("Seleção para o mestrado em Teoria Literária"))
        self.assertIn("historia", c("XXXIII Simpósio Nacional de História - ANPUH"))
        self.assertIn("fisica", c("Escola de verão em física teórica"))
        self.assertIn("educacao-fisica", c("Congresso de Educação Física e Fisioterapia"))
        self.assertNotIn("fisica", c("Congresso de Educação Física e Fisioterapia"))

    def test_chamada_que_cita_muitas_areas_e_geral(self):
        t = radar.norm("Chamada Universal: ciências médicas, direito, economia, história, química, agronomia, psicologia e artes")
        self.assertEqual(radar.classificar_areas(t, self.AREAS), ["geral"])

    def test_areas_somadas_em_itens_gravados(self):
        s = lambda atuais, t: radar.areas_somadas(atuais, radar.norm(t), self.AREAS)
        self.assertEqual(s(["geral"], "Prêmio de teatro e dança"), ["artes"])
        self.assertEqual(s(["economia"], "Encontro de economia e demografia"), ["economia", "planejamento-urbano"])
        self.assertEqual(s(["economia"], "Chamada sem termo de área"), ["economia"])

    def test_grandes_areas_em_ordem_da_capes(self):
        g = radar.grandes_areas(self.AREAS)
        self.assertEqual(list(g), radar.GRANDES_AREAS)
        self.assertEqual(sum(len(v) for v in g.values()), len(self.AREAS))


class LeituraDoEdital(unittest.TestCase):
    def test_regras_de_submissao(self):
        texto = ("Chamada de trabalhos. Os trabalhos devem ser inéditos e podem ser redigidos em português, "
                 "inglês ou espanhol. Modalidades: resumo expandido (até 4 páginas) e pôster. "
                 "Eixos temáticos: Educação ambiental; Políticas públicas de saúde; Tecnologias educacionais. "
                 "Inscrições até 10 de março.")
        l = radar.leitura_do_edital(texto)
        self.assertTrue(l["inedito"])
        self.assertNotIn("republica", l)
        self.assertEqual(l["idiomas"], ["pt", "en", "es"])
        self.assertEqual(l["modalidades"], ["poster", "resumo-expandido"])
        self.assertEqual(l["temas"], ["Educação ambiental", "Políticas públicas de saúde", "Tecnologias educacionais"])

    def test_republicacao_e_versao_estendida(self):
        l = radar.leitura_do_edital("Call for papers. Extended versions of papers previously presented "
                                    "at conferences are welcome. Full papers in English.")
        self.assertTrue(l["republica"])
        self.assertIn("artigo-completo", l["modalidades"])
        self.assertEqual(l["idiomas"], ["en"])

    def test_temas_param_no_corte(self):
        l = radar.leitura_do_edital("GT 1 - Pesca artesanal GT 2 - Aquicultura familiar GT 3 - Economia solidária "
                                    "Prazo de submissão: 5 de abril")
        self.assertEqual(l["temas"], ["Pesca artesanal", "Aquicultura familiar", "Economia solidária"])

    def test_texto_sem_nada(self):
        self.assertIsNone(radar.leitura_do_edital(""))


class CopiaDoWordpress(unittest.TestCase):
    def test_sufixo_de_copia_e_o_mesmo_link(self):
        a = radar.link_sem_copia("https://www.x.org/v1/sbf/escola-de-verao/")
        self.assertEqual(a, radar.link_sem_copia("https://www.x.org/v1/sbf/escola-de-verao-2/"))
        self.assertNotEqual(radar.link_sem_copia("https://x.org/edital-01-2026"), radar.link_sem_copia("https://x.org/edital-01-2027"))
        self.assertNotEqual(radar.link_sem_copia("https://x.org/bolsa/1"), radar.link_sem_copia("https://x.org/bolsa/2"))
