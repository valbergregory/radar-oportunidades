"""Coleta: leitor WordPress, reserva, filtros de título e segurança dos links e downloads."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

import radar

AREAS = {"geral": {"nome": "Geral", "termos": []}}


class Fontes(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.db, radar.DB = radar.DB, Path(self.pasta.name) / "radar.db"
        self.saida, radar.SAIDA = radar.SAIDA, Path(self.pasta.name)  # falhas.txt vai para a pasta temporária
        self.sleep, radar.time.sleep = radar.time.sleep, (lambda s: None)
        self.manuais, radar.MANUAIS = radar.MANUAIS, Path(self.pasta.name) / "sem-manuais.yaml"

    def tearDown(self):
        radar.DB, radar.time.sleep, radar.SAIDA, radar.MANUAIS = self.db, self.sleep, self.saida, self.manuais
        self.pasta.cleanup()

    def titulos(self):
        con = sqlite3.connect(radar.DB)
        return sorted(r[0] for r in con.execute("SELECT titulo FROM oportunidades"))

    def test_wordpress_le_titulo_data_e_resumo(self):
        itens = radar.coletar_wordpress({"url": "file:tests/amostras/wordpress.json"})
        self.assertEqual(itens[0]["titulo"], "Edital Nº 06/2026 – Centelha 3 Alagoas")
        self.assertEqual(itens[0]["publicado"], "2026-11-20")
        self.assertIn("até 04/12/2026", itens[0]["contexto"])

    def test_link_que_nao_e_http_fica_de_fora(self):
        radar.coletar([{"nome": "WP", "url": "file:tests/amostras/wordpress.json", "formato": "wordpress",
                        "ignorar": "resultado", "dias_max": 3650}], AREAS)
        self.assertEqual(self.titulos(), ["Edital Nº 06/2026 – Centelha 3 Alagoas"])

    def test_exigir_limpar_titulo_e_max_itens(self):
        radar.coletar([{"nome": "Feed", "url": "file:tests/amostras/feed.xml", "formato": "rss",
                        "exigir": "inscric|chamada|congresso", "limpar_titulo": r"^\d{6,8}_\s*", "max_itens": 3}], AREAS)
        self.assertEqual(self.titulos(), ["Abertas as inscrições para o Congresso Nacional 2027",
                                          "Chamada para dossiê temático"])

    def test_reserva_quando_o_principal_falha(self):
        fonte = {"nome": "Com reserva", "url": "file:tests/amostras/nao-existe.html",
                 "reserva": {"url": "file:tests/amostras/feed.xml", "formato": "rss", "exigir": "congresso"}}
        itens, usada = radar.ler_fonte(fonte)
        self.assertEqual(usada["formato"], "rss")
        self.assertEqual(len(itens), 4)  # os filtros (exigir) valem depois, na coleta
        radar.coletar([fonte], AREAS)
        self.assertEqual(self.titulos(), ["Abertas as inscrições para o Congresso Nacional 2027"])

    def test_sem_reserva_o_erro_aparece(self):
        with self.assertRaises(Exception):
            radar.ler_fonte({"nome": "X", "url": "file:tests/amostras/nao-existe.html"})

    def test_baixar_recusa_endereco_que_nao_e_http(self):
        for url in ("javascript:alert(1)", "ftp://exemplo.invalid/x", "data:text/html,oi"):
            with self.assertRaises(ValueError):
                radar.baixar(url, tentativas=1)

    def test_respeita_robots_txt(self):
        class Robots:
            status_code, text = 200, "User-agent: *\nDisallow: /privado/\n"
        original = radar.requests.get
        try:
            radar.requests.get = lambda *a, **k: Robots()
            radar._robots.clear()
            self.assertTrue(radar.permitido("https://site.invalid/editais/1"))
            self.assertFalse(radar.permitido("https://site.invalid/privado/x"))
            with self.assertRaises(radar.BloqueadoPorRobots):
                radar.baixar("https://site.invalid/privado/x", tentativas=1)
            self.assertEqual(radar.erro_curto(radar.BloqueadoPorRobots("x")), "bloqueado pelo robots.txt")
        finally:
            radar.requests.get = original
            radar._robots.clear()

    def test_baixar_recusa_arquivo_grande_demais(self):
        class Resposta:
            def __init__(self, cabecalho, pedacos): self.headers, self.pedacos = cabecalho, pedacos
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def raise_for_status(self): pass
            def iter_content(self, n): yield from self.pedacos
        original = radar.requests.get
        try:
            # o servidor anuncia o tamanho
            radar.requests.get = lambda *a, **k: Resposta({"Content-Length": str(radar.MAX_BYTES + 1)}, [])
            with self.assertRaises(ValueError):
                radar.baixar("https://exemplo.invalid/enorme.pdf", tentativas=1)
            # o servidor não anuncia: para de ler ao passar do limite
            radar.requests.get = lambda *a, **k: Resposta({}, [b"x" * (radar.MAX_BYTES // 2)] * 3)
            with self.assertRaises(ValueError):
                radar.baixar("https://exemplo.invalid/enorme.pdf", tentativas=1)
            radar.requests.get = lambda *a, **k: Resposta({}, [b"ok"])
            self.assertEqual(radar.baixar("https://exemplo.invalid/pequeno.pdf", tentativas=1), b"ok")
        finally:
            radar.requests.get = original

    def test_qualis_das_chamadas_de_revistas(self):
        qualis = ({"0034-9240": {"ADMINISTRAÇÃO": "A3", "DIREITO": "A2"}, "2357-8017": {"ADMINISTRAÇÃO": "A4"}},
                  {"administracao-publica": ["ADMINISTRAÇÃO"], "direito": ["DIREITO"], "economia": ["ECONOMIA"]})
        areas = {"administracao-publica": {"nome": "Administração pública"}, "direito": {"nome": "Direito"}}
        fonte = {"issn": ["0034-9240", "2357-8017"], "area_padrao": "administracao-publica"}
        item = {"areas": ["administracao-publica", "direito", "economia"]}
        # o melhor estrato entre os ISSN, em cada área do item que a revista tem
        self.assertEqual(radar.qualis_do_item(item, fonte, areas, qualis),
                         [{"area": "Administração pública", "estrato": "A3"}, {"area": "Direito", "estrato": "A2"}])
        # item "geral": vale a área padrão da fonte
        self.assertEqual(radar.qualis_do_item({"areas": ["geral"]}, fonte, areas, qualis),
                         [{"area": "Administração pública", "estrato": "A3"}])
        # fonte sem ISSN (associação): nada
        self.assertEqual(radar.qualis_do_item(item, {}, areas, qualis), [])

    def test_qualis_do_repositorio_carrega(self):
        por_issn, mapa = radar.carregar_qualis()
        self.assertEqual(por_issn["1984-2902"]["COMPUTAÇÃO"], "A4")  # iSys
        self.assertEqual(mapa["sistemas-de-informacao"], ["COMPUTAÇÃO"])

    def test_data_com_porcentagem_do_ojs(self):
        self.assertEqual(radar.data_do_feed({"published": "%2026-%05-%18T10:00:00Z"}), "2026-05-18")
        self.assertEqual(radar.data_do_feed({"updated": "%2026-%11-%14UTC"}), "2026-11-14")
        self.assertEqual(radar.data_do_feed({"published": "sem data"}), "")
        itens = radar.coletar_rss({"url": "file:tests/amostras/ojs.atom"})
        self.assertEqual(itens[0]["publicado"], "2026-05-18")

    def test_fontes_yaml_e_valido(self):
        import yaml
        fontes = yaml.safe_load(Path("config/fontes.yaml").read_text(encoding="utf-8"))["fontes"]
        for f in fontes:
            self.assertIn(f.get("formato", "html"), ("html", "rss", "plone", "wordpress", "pagina-evento", "blocos", "nuxt", "programa", "sigaa"), f["nome"])
            self.assertIn(f.get("alcance"), ("local", "estadual", "nacional", "internacional"), f["nome"])
            for chave in ("exigir", "ignorar", "padrao_link", "limpar_titulo"):
                for cfg in (f, f.get("reserva") or {}):
                    if cfg.get(chave):
                        __import__("re").compile(cfg[chave])


if __name__ == "__main__":
    unittest.main()


ABEIN_TESTE = {"nome": "ABEIN", "url": "file:tests/amostras/evento-inicio.html", "formato": "pagina-evento",
               "padrao_link": r"enei[a-z0-9-]*20\d{2}", "tipo_padrao": "evento", "area_padrao": "economia"}


class EventoAnual(unittest.TestCase):
    setUp, tearDown, titulos = Fontes.setUp, Fontes.tearDown, Fontes.titulos

    def escrever_manuais(self, texto):
        radar.MANUAIS.write_text(texto, encoding="utf-8")

    def test_pagina_evento_acha_edicao_do_ano_prazo_de_submissao_e_areas(self):
        itens = radar.coletar_pagina_evento(ABEIN_TESTE)
        self.assertEqual([i["titulo"] for i in itens], ["XI ENEI 2027 – Encontro de Exemplo"])  # 2025 fica de fora
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2027-02-01")  # não 30/04 (ouvintes)
        self.assertIn("Políticas públicas", itens[0]["contexto"])

    def test_manual_e_coletado_viram_um_so_item(self):
        self.escrever_manuais("""itens:
  - titulo: "XI ENEI 2027 – Encontro Nacional"
    fonte: ABEIN
    link: http://www.abein.org/xi-enei-2027
    tipo: evento
    areas: [economia]
    publico: [mestrado, pesquisador]
    marcadores: [submissao]
    prazo: 2027-02-01
    evento: {inicio: 2027-05-18, fim: 2027-05-21, local: "Vitória (ES)"}
    casar: \\benei\\b.*2027
""")
        radar.coletar([ABEIN_TESTE], {"economia": {"nome": "Economia", "termos": ["economia"]}})
        self.assertEqual(self.titulos(), ["XI ENEI 2027 – Encontro Nacional"])
        con = radar.abrir_db()
        item = radar.abertas(con)[0]
        self.assertEqual((item["prazo"], item["manual"], item["publico"], item["marcadores"], item["evento"]["fim"]),
                         ("2027-02-01", 1, ["mestrado", "pesquisador"], ["submissao"], "2027-05-21"))
        # Uma segunda execução (e o "gerar") não duplica nem apaga a data de entrada
        radar.aplicar_manuais(con, radar.carregar_manuais())
        self.assertEqual(con.execute("SELECT COUNT(*) FROM oportunidades").fetchone()[0], 1)

    def test_manual_com_link_igual_ao_coletado_tem_o_mesmo_id(self):
        m = {"link": "https://abein.org/xi-enei-2027/"}
        self.assertIsNotNone(radar.ja_manual({"link": "http://www.abein.org/xi-enei-2027", "titulo": "x"}, {"nome": "Y"}, [m]))
        self.assertIsNone(radar.ja_manual({"link": "http://www.abein.org/x-enei-2026", "titulo": "X ENEI 2026"},
                                          {"nome": "ABEIN"}, [dict(m, fonte="ABEIN", casar=r"\benei\b.*2027")]))

    def test_manual_invalido_falha_com_mensagem_clara(self):
        self.escrever_manuais("itens:\n  - titulo: Sem link\n    fonte: X\n    tipo: evento\n    areas: [geral]\n")
        with self.assertRaises(SystemExit) as erro:
            radar.carregar_manuais()
        self.assertIn("falta o campo 'link'", str(erro.exception))

    def test_manual_vencido_sai_da_lista(self):
        self.escrever_manuais("""itens:
  - {titulo: "Evento antigo 2026", fonte: X, link: "https://x.invalid/e", tipo: evento, areas: [geral], prazo: 2026-01-10}
""")
        con = radar.abrir_db()
        radar.aplicar_manuais(con, radar.carregar_manuais())
        self.assertEqual(radar.abertas(con), [])

    def test_ics_traz_prazo_e_dias_do_evento(self):
        item = {"id": "a" * 16, "titulo": "XI ENEI 2027", "link": "http://www.abein.org/xi-enei-2027",
                "prazo": "2027-02-01", "evento": {"inicio": "2027-05-18", "fim": "2027-05-21", "local": "Vitória, ES"}}
        linhas = radar.vevento_do_evento(item)
        self.assertIn("DTSTART;VALUE=DATE:20270518", linhas)
        self.assertIn("DTEND;VALUE=DATE:20270522", linhas)  # fim exclusivo
        self.assertIn("LOCATION:Vitória\\, ES", linhas)
        self.assertEqual(radar.vevento_do_evento({"id": "b", "titulo": "x", "link": "y"}), [])

    def test_manuais_yaml_do_projeto_e_valido(self):
        import yaml
        areas = set(yaml.safe_load((radar.RAIZ / "config" / "areas.yaml").read_text(encoding="utf-8"))["areas"]) | {"geral"}
        for m in radar.carregar_manuais(radar.RAIZ / "config" / "manuais.yaml"):
            self.assertTrue(set(m["areas"]) <= areas, m["titulo"])
            self.assertTrue(set(m.get("marcadores") or []) <= {"submissao", "chamada-artigos", "fomento-evento"})
class Transparencia(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.originais = radar.DB, radar.DOCS
        radar.DB, radar.DOCS = Path(self.pasta.name) / "radar.db", Path(self.pasta.name)

    def tearDown(self):
        radar.DB, radar.DOCS = self.originais
        self.pasta.cleanup()

    def test_pagina_da_fonte(self):
        self.assertEqual(radar.pagina_da_fonte({"url": "https://sober.org.br/feed/", "formato": "rss"}), "https://sober.org.br/")
        self.assertEqual(radar.pagina_da_fonte({"url": "https://x.br/index.php/rev/gateway/plugin/AnnouncementFeedGatewayPlugin/atom",
                                                "formato": "rss"}), "https://x.br/index.php/rev/announcement")
        self.assertEqual(radar.pagina_da_fonte({"url": "https://x.br/wp-json/wp/v2/posts", "formato": "wordpress",
                                                "pagina": "https://x.br/editais/"}), "https://x.br/editais/")

    def test_fontes_json_com_leitura_erro_e_desligada(self):
        con = radar.abrir_db()
        radar.registrar(con, "A", True, 12)
        radar.registrar(con, "B", False, 0, "HTTP 403")
        radar.registrar(con, "B", False, 0, "HTTP 403")
        fontes = [{"nome": "A", "url": "https://a.br/feed/", "formato": "rss"},
                  {"nome": "B", "url": "https://b.br/editais"},
                  {"nome": "C", "url": "https://c.br/", "ativa": False, "motivo": "Erro de certificado"}]
        radar.gerar_fontes(con, fontes, [{"fonte": "A"}, {"fonte": "A"}])
        d = {f["nome"]: f for f in json.loads((radar.DOCS / "fontes.json").read_text())["fontes"]}
        self.assertEqual((d["A"]["status"], d["A"]["coleta"], d["A"]["analisados"], d["A"]["abertos"]), ("ok", "RSS", 12, 2))
        self.assertEqual((d["B"]["status"], d["B"]["erro"], d["B"]["falhas_seguidas"], d["B"]["coleta"]), ("erro", "HTTP 403", 2, "HTML"))
        self.assertEqual((d["C"]["status"], d["C"]["erro"]), ("desativada", "Erro de certificado"))
        self.assertTrue(d["A"]["lida_em"])

    def test_ics_individual_so_com_prazo(self):
        itens = [{"id": "a" * 16, "titulo": "Chamada X, com vírgula; e ponto", "link": "https://x.br/1", "prazo": "2027-02-01"},
                 {"id": "b" * 16, "titulo": "Sem prazo", "link": "https://x.br/2", "prazo": None}]
        radar.gerar_ics_individuais(itens)
        arquivos = sorted(p.name for p in (radar.DOCS / "ics").glob("*.ics"))
        self.assertEqual(arquivos, ["a" * 16 + ".ics"])
        texto = (radar.DOCS / "ics" / arquivos[0]).read_bytes().decode()
        self.assertIn("DTSTART;VALUE=DATE:20270201", texto)
        self.assertIn(r"vírgula\; e", texto.replace("\r\n ", ""))
        self.assertTrue(all(len(l.encode()) <= 75 for l in texto.split("\r\n")))


AREAS_ECONOMIA = {"economia": {"nome": "Economia", "termos": ["economia"]}}


class FontesNovas(unittest.TestCase):
    """Bloco C: cartões (blocos), dados de sites Nuxt, páginas de programa,
    datas em inglês e o mesmo edital vindo de duas fontes."""
    setUp, tearDown, titulos = Fontes.setUp, Fontes.tearDown, Fontes.titulos

    def test_blocos_pega_titulo_link_da_chamada_e_periodo(self):
        itens = radar.coletar_blocos({"url": "file:tests/amostras/blocos-chamadas.html",
                                      "seletor_item": "div.collapsible", "seletor_titulo": "span.edital__title",
                                      "texto_link": "chamada|edital"})
        self.assertEqual(len(itens), 1)  # o bloco sem link fica de fora
        self.assertEqual(itens[0]["link"], "https://agencia.exemplo/chamada-12-2030")  # não o anexo
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2030-12-15")

    def test_blocos_le_dia_desenhado_em_imagens(self):
        itens = radar.coletar_blocos({"url": "file:tests/amostras/blocos-chamadas.html",
                                      "seletor_item": "a:has(.calendar__title)", "seletor_titulo": ".calendar__title",
                                      "digito_imagem": r"number-(\d)\.svg"})
        self.assertEqual(itens[0]["titulo"], "Programa Exemplo de Doutoramento")
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2030-12-30")

    def test_contexto_seguinte_le_o_cronograma_abaixo_do_link(self):
        itens = radar.coletar_html({"url": "file:tests/amostras/blocos-chamadas.html", "padrao_link": "/downloads/Edital_",
                                    "contexto_seguinte": True})
        self.assertEqual([radar.extrair_prazo(i["contexto"]) for i in itens], ["2030-02-20", "2030-12-20"])

    def test_nuxt_so_chamadas_abertas_com_prazo_e_valor(self):
        itens = radar.coletar_nuxt({"url": "file:tests/amostras/nuxt.html",
                                    "link_modelo": "https://fap.exemplo/chamadas/{slug}"})
        self.assertEqual([i["titulo"] for i in itens], ["CHAMADA EXEMPLO 07/2030 - Apoio a eventos"])
        self.assertEqual(itens[0]["link"], "https://fap.exemplo/chamadas/chamada-exemplo-07-2030")
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2030-02-12")
        self.assertEqual(radar.valor_do_texto(itens[0]["contexto"]), "R$ 80.000.000,00")
        self.assertIn("organização de eventos", itens[0]["contexto"])  # sem as marcas de HTML

    def test_programa_aberto_vira_item_com_prazo(self):
        itens = radar.coletar_programa({"nome": "X", "url": "file:tests/amostras/programa-aberto.html",
                                        "aberto": r"call for applications? \d{4} is open"})
        self.assertEqual(itens[0]["titulo"], "Example Excellence Scholarship")
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2030-01-06")  # não os resultados de abril
        pagina = "https://programa.exemplo/eiffel"  # a própria página do programa é o link da chamada
        self.assertTrue(radar.link_direto(pagina, {"formato": "programa", "url": pagina}))

    def test_programa_que_ainda_vai_abrir_nao_entra_e_nao_e_erro(self):
        fonte = {"nome": "Y", "url": "file:tests/amostras/programa-em-breve.html", "formato": "programa"}
        self.assertEqual(radar.datas_do_programa(radar.datas_por_extenso(
            "7 april 2031: launch of the call (tbc) 8 september 2031: deadline for submitting proposals")),
            ([radar.dt.date(2031, 9, 8)], [radar.dt.date(2031, 4, 7)]))
        self.assertEqual(radar.ler_fonte(fonte)[0], [])
        _, _, leitura = radar.coletar([fonte], AREAS)
        self.assertIsNone(leitura["Y"]["erro"])

    def test_datas_em_ingles_e_sem_o_de(self):
        self.assertEqual(radar.datas_por_extenso("deadline: january 6, 2030 and 8th september 2030; 30 dez 2030"),
                         "deadline: 06/01/2030 and 08/09/2030; 30/12/2030")
        self.assertEqual(radar.extrair_prazo("Applications close on 15 March 2030."), "2030-03-15")

    def test_so_areas_e_marcadores_da_fonte(self):
        fonte = {"nome": "Ampla", "url": "file:tests/amostras/blocos-chamadas.html", "formato": "blocos",
                 "seletor_item": "div.collapsible", "seletor_titulo": "span.edital__title",
                 "so_areas": True, "marcadores": ["exterior"]}
        radar.coletar([fonte], AREAS_ECONOMIA)
        radar.coletar([dict(fonte, nome="Ampla 2")], {"biologia": {"nome": "Biologia", "termos": ["biologia"]}})
        con = radar.abrir_db()
        linhas = con.execute("SELECT fonte, marcadores FROM oportunidades").fetchall()
        self.assertEqual([tuple(l) for l in linhas], [("Ampla", '["exterior"]')])  # sem biologia, nada da "Ampla 2"

    def test_mesmo_link_em_outra_fonte_fica_anotado(self):
        cnpq = {"nome": "CNPq", "url": "file:tests/amostras/blocos-chamadas.html", "formato": "blocos",
                "seletor_item": "div.collapsible", "seletor_titulo": "span.edital__title", "texto_link": "chamada"}
        radar.coletar([cnpq, dict(cnpq, nome="Unicamp Grant Office")], AREAS)
        con = radar.abrir_db()
        itens = radar.abertas(con)
        self.assertEqual([(i["fonte"], i["divulgadores"]) for i in itens], [("CNPq", ["CNPq", "Unicamp Grant Office"])])

    def test_mesmo_edital_em_duas_fontes_vira_um_item(self):
        base = {"prazo": None, "divulgado_por": None, "manual": 0}
        itens = radar.juntar_fontes([
            dict(base, fonte="Unicamp Grant Office", titulo="Chamada CNPq Nº 33/2026 – Produtividade",
                 link="https://www.gov.br/cnpq/chamada-33.pdf", divulgado_por="Unicamp Grant Office"),
            dict(base, fonte="CNPq", titulo="Chamada CNPq nº 033/2026 - Bolsas de Produtividade",
                 link="https://www.gov.br/cnpq/chamada-33", prazo="2027-01-07"),
            dict(base, fonte="CONFAP", titulo="Horizon Europe", link="https://ec.europa.eu/he",
                 divulgado_por="CONFAP"),
            dict(base, fonte="Unicamp Grant Office", titulo="Horizon Europe – Cluster 6",
                 link="http://ec.europa.eu/he/", divulgado_por="Unicamp Grant Office"),
            dict(base, fonte="FAPEAL", titulo="Edital FAPEAL publicado em 15/04/2026", link="https://a.invalid/1"),
            dict(base, fonte="FAPEAL", titulo="Edital FAPEAL de 20/04/2026", link="https://a.invalid/2"),
        ])
        self.assertEqual([(i["fonte"], i["divulgadores"], i["prazo"]) for i in itens], [
            ("CNPq", ["CNPq", "Unicamp Grant Office"], "2027-01-07"),  # fica o da fonte de origem
            ("CONFAP", ["CONFAP", "Unicamp Grant Office"], None),      # mesmo link, só repasses
            ("FAPEAL", None, None), ("FAPEAL", None, None)])           # data no título não é número de edital


class CrawlDelay(unittest.TestCase):
    def test_respeita_o_intervalo_pedido_no_robots(self):
        from unittest import mock
        from urllib.robotparser import RobotFileParser
        regras = RobotFileParser()
        regras.parse(["User-agent: *", "Crawl-delay: 10", "Disallow: /download/"])
        radar._robots["https://lento.exemplo"] = regras
        radar._ultimo_pedido["lento.exemplo"] = 1000.0
        with mock.patch("radar.time.monotonic", return_value=1002.0), mock.patch("radar.time.sleep") as dormir:
            radar.esperar_vez("https://lento.exemplo/pagina")
        dormir.assert_called_once_with(8.0)
        del radar._robots["https://lento.exemplo"], radar._ultimo_pedido["lento.exemplo"]


class RobotsComCuringas(unittest.TestCase):
    """robots.txt segue a RFC 9309 (curingas, regra mais longa vence)."""

    def regras(self, *linhas):
        r = radar.RegrasRobots()
        r.parse(list(linhas))
        return r

    def test_allow_com_curinga_libera_o_caminho(self):
        r = self.regras("User-Agent: *", "Allow: /extensao/*", "Allow: /etc/revistas/*", "Disallow: /")
        self.assertTrue(r.can_fetch("*", "https://sou.ucs.br/etc/revistas/index.php/rosadosventos/gateway/x/atom"))
        self.assertFalse(r.can_fetch("*", "https://sou.ucs.br/outra/pagina"))

    def test_regra_mais_longa_vence_e_dolar_fecha(self):
        r = self.regras("User-agent: *", "Disallow: /download/", "Allow: /download/edital$", "Disallow: /*.pdf$")
        self.assertTrue(r.can_fetch("*", "https://x.br/download/edital"))
        self.assertFalse(r.can_fetch("*", "https://x.br/download/edital2"))
        self.assertFalse(r.can_fetch("*", "https://x.br/arquivos/a.pdf"))
        self.assertTrue(r.can_fetch("*", "https://x.br/arquivos/a.pdf?v=1"))

    def test_so_vale_o_grupo_de_todos(self):
        r = self.regras("User-agent: GPTBot", "Disallow: /", "", "User-agent: *", "Disallow:")
        self.assertTrue(r.can_fetch("*", "https://x.br/qualquer"))
        r = self.regras("User-agent: *", "Disallow: /")
        self.assertFalse(r.can_fetch("*", "https://x.br/"))
        self.assertTrue(self.regras().can_fetch("*", "https://x.br/"))

    def test_crawl_delay_continua(self):
        r = self.regras("User-agent: *", "Crawl-delay: 10", "Allow: /a/*", "Disallow: /")
        self.assertEqual(r.crawl_delay("*"), 10)


class Sigaa(unittest.TestCase):
    """Listas públicas de processos seletivos do SIGAA (G5)."""

    def test_tabela_um_item_por_edital_com_cursos_e_prazo(self):
        fonte = {"url": "file:tests/amostras/sigaa-tabela.html", "pagina": "https://sigaa.exemplo/lista.jsf"}
        itens = radar.coletar_sigaa(fonte)
        self.assertEqual(len(itens), 2)
        primeiro = itens[0]
        self.assertEqual(primeiro["titulo"], "EDITAL PPGX 01-2027 REGULAR \u2013 QUÍMICA (mestrado), QUÍMICA (doutorado)")
        self.assertTrue(primeiro["link"].startswith("https://sigaa.exemplo/lista.jsf#edital-ppgx-01-2027"))
        self.assertNotEqual(primeiro["link"], itens[1]["link"])
        self.assertEqual(radar.extrair_prazo(primeiro["contexto"]), "2027-01-20")
        self.assertEqual(radar.extrair_prazo(itens[1]["contexto"]), "2027-02-14")

    def test_tabela_sem_coluna_nivel_junta_edital_repetido(self):
        itens = radar.coletar_sigaa({"url": "file:tests/amostras/sigaa-tabela-sem-nivel.html"})
        self.assertEqual(len(itens), 1)
        self.assertEqual(itens[0]["titulo"], "Edital nº 02/2027 - Seleção 2027.1 \u2013 ENFERMAGEM")
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2027-01-14")

    def test_cartoes_lidos_como_blocos(self):
        fonte = {"url": "file:tests/amostras/sigaa-cartoes.html", "formato": "blocos",
                 "seletor_item": ".br-card", "seletor_titulo": ".card-header",
                 "texto_link": "edital e documentos"}
        itens = radar.coletar_blocos(fonte)
        self.assertEqual(len(itens), 1)
        self.assertIn("MESTRADO EM ENFERMAGEM", itens[0]["titulo"])
        self.assertIn("documentos.jsf?id=111", itens[0]["link"])
        self.assertEqual(radar.extrair_prazo(itens[0]["contexto"]), "2027-01-25")

    def test_ancora_distingue_editais_da_mesma_lista(self):
        a = radar.link_normalizado("https://sigaa.exemplo/lista.jsf?nivel=S#edital-01")
        b = radar.link_normalizado("https://sigaa.exemplo/lista.jsf?nivel=S#edital-02")
        self.assertNotEqual(a, b)
        self.assertEqual(radar.link_normalizado("http://www.x.org/a/"), radar.link_normalizado("https://x.org/a"))
