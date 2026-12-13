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
            self.assertIn(f.get("formato", "html"), ("html", "rss", "plone", "wordpress", "pagina-evento"), f["nome"])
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
