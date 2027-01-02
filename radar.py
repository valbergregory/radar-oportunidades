#!/usr/bin/env python3
"""Radar de Oportunidades.

Coleta editais, seleções, eventos e vagas em fontes públicas, classifica por
área e tipo, guarda em SQLite e gera site, rascunho de newsletter e calendário.

Uso:
    python radar.py coletar
    python radar.py gerar --perfil valber
    python radar.py tudo --perfil valber
"""
import argparse
import datetime as dt
from zoneinfo import ZoneInfo
import hashlib
import html
import io
import json
import logging
import os
import re
import sqlite3
import sys
import time
import unicodedata
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import feedparser
import requests
import yaml
from bs4 import BeautifulSoup

try:  # opcional: sem ele, os PDFs dos editais não são lidos
    from pypdf import PdfReader
    logging.getLogger("pypdf").setLevel(logging.ERROR)
except ImportError:
    PdfReader = None

RAIZ = Path(__file__).resolve().parent
DB = RAIZ / "dados" / "radar.db"
DOCS = RAIZ / "docs"
SAIDA = RAIZ / "saida"
# Endereço público do site (muda quando sair o domínio ufal.br pedido ao NTI).
SITE = "https://valbergregory.github.io/radar-oportunidades/"
UA = {  # alguns portais (gov.br) recusam clientes que não se parecem com navegador
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/131.0 Safari/537.36 RadarOportunidades/0.2",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9",
}
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
# 20/11/2026, 20/11/26, 20.11.2026, 20 de novembro de 2026, 20 de nov. de 2026, 27 de abril 2026
DATA = re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})\b|"
                  r"\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b|"
                  r"\b(\d{1,2})o? de (" + "|".join(MESES) + r")[a-z]*\.?,?(?: de)? (\d{4})\b")
# Data de Alagoas: o GitHub Actions roda em UTC e, depois das 21h, já seria o dia seguinte.
HOJE = dt.datetime.now(ZoneInfo("America/Maceio")).date()
# Uma data só vale como prazo se o trecho entre ela e a data anterior tiver um
# destes termos. Datas de "publicado em" ou "atualizado em" não são prazo.
PRAZO_FORTE = re.compile(r"inscric|submiss|envio d|recebimento d|data[- ]limite|deadline|closing date|"
                         r"applications? (close|due)|apply by")
PRAZO_FRACO = re.compile(r"prazo|\bate\b|encerra|termino")
OUTRA_ETAPA = re.compile(r"resultad|recurso|homolog|divulg|julgament|contrat|vigenc|execu|"
                         r"analise|avaliac|entrevist|matricul|pagament")
# O que liga as duas pontas de um período: "10/11/2026 a 20/11/2026",
# "24 de agosto de 2026 até as 18h do dia 17 de fevereiro de 2027" e, em
# cronogramas em tabela, só o espaço entre as colunas: "13/11/2026 04/12/2026".
CONTINUA = re.compile(r"\s*(?:,?\s*(?:a|ate|e|ao|-)\s+(?:(?:as\s+)?\d{1,2}h\d{0,2}(?:min)?\s+"
                      r"(?:de|do dia)\s+|o dia\s+|do dia\s+)?)?")
SUFIXO = re.compile(r"\s*[-–]\s*(alterac|retificac|errata|prorrogac|republicac)\w*.*$")
NAO_PRAZO = re.compile(r"(publicad|atualizad|divulgad|postad)\w*( em)?[^0-9]{0,25}$")
ANO = re.compile(r"\b(20\d{2})\b")
# Documentos anexos ao edital: os que podem trazer o prazo e os que indicam que
# as inscrições já acabaram (comparados sem acento, em minúsculas).
DOC_EDITAL = re.compile(r"edital|chamada|retifica|prorroga|errata|cronograma|alterac")
DOC_ENCERRADO = re.compile(r"resultado|homologac|encerrament|classificac|convocac|"
                           r"recursos esgotados")
VERSAO_LEITURA = 9  # suba quando a leitura ou a classificação melhorar: tudo é relido
RELER_APOS_DIAS = 7  # itens sem prazo são relidos (pode surgir prorrogação ou resultado)
PERTO_DO_PRAZO = 5   # itens com prazo nos próximos dias são relidos (prorrogação costuma sair aí)
RELER_PERTO_APOS = 3  # ... no máximo uma vez a cada tantos dias

# Usado quando a fonte não define "padrao_link": o texto do link precisa
# parecer uma oportunidade.
GERAL = re.compile(
    r"edital|chamada|selecao|processo seletivo|inscric|bolsa|concurso|"
    r"congresso|simposio|seminario|call for papers|mestrado|doutorado|vaga|"
    r"competic|olimpiad|hackathon|maratona de programacao|premio"
)

TIPOS = [  # a ordem importa, vale o primeiro que casar
    ("competicao", r"competic|olimpiad|hackathon|maratona de programacao|\bpremios?\b|"
                   r"concurso (de|para) (projetos|ideias|startups|inovac|fotografi|redac|artigos|"
                   r"monografi|tcc|dissertac|teses|trabalhos academicos)"),
    ("evento", r"congresso|simposio|seminario|\bcoloquio|workshop|call for papers|"
               r"submissao de (trabalhos|artigos)|jornada|\bencontro\b|"
               r"comunicacao oral|poster"),
    # Chamada de revista (dossiê, número especial); num congresso, já ficou "evento" acima.
    # (Fomento PARA revistas, como o Programa Editorial do CNPq, continua fomento.)
    ("publicacao", r"^(?!.*(programa editorial|editoracao|apoio a (revistas|periodicos|publicacoes)))"
                   r".*(dossie|numero (tematico|especial)|edicao (tematica|especial)|special issue|"
                   r"chamada (de|para) (artigos|manuscritos|publicacao|dossie)|call for (manuscripts|articles)|"
                   r"submissao de manuscritos|\brevista\b.*\bchamada\b|\bchamada\b.*\brevista\b)"),
    ("estagio", r"\bestagi|\btrainee|jovem aprendiz|menor aprendiz|programa de aprendiz"),
    ("concurso-vaga", r"concurso|professor substituto|remocao|redistribuicao|"
                      r"processo seletivo interno"),
    # "Bolsas de mestrado", "seleção de bolsistas": é bolsa, não seleção de pós.
    ("bolsa", r"\bbolsas? (de |para )?(pos-graduacao|pos-doutorado|mestrado|doutorado|iniciacao)|\bbolsistas?\b"),
    ("pos-graduacao", r"mestrado|doutorado|pos-graduacao|aluno (regular|especial)"),
    ("bolsa", r"\bbolsas?\b|bolsista|\bmonitor(es|a|as|ia)?\b|\binstrutor|\btutor"),
    ("emprego", r"\bempregos?\b|contratac|\bclt\b|\bvagas?\b|oportunidade de trabalho|"
                r"processo seletivo para (analista|assistente|tecnico|desenvolvedor)"),
    ("fomento", r"edital|chamada|fomento|auxilio|subvencao"),
]
ALCANCES = ("local", "estadual", "nacional", "internacional")
IDIOMAS = ("pt", "en", "es", "outro")
# Tipos que o site mostra como "em breve": os itens vão para o tipo indicado até a
# seção abrir (ex.: uma seleção de pesquisador classificada como emprego aparece em
# "Concursos e seleções"). O banco guarda o tipo original.
TIPOS_EM_BREVE = {"emprego": "concurso-vaga"}


def norm(texto):
    """Minúsculas sem acento, para comparar palavras-chave."""
    return unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()


def limpar(texto):
    return " ".join((texto or "").split())


# ----------------------------------------------------------------- coleta

MAX_BYTES = 15 * 1024 * 1024  # página ou PDF maior que isso não é edital: é engano ou abuso


INTERVALO = 1.0  # segundos entre duas requisições ao mesmo site
_robots, _ultimo_pedido = {}, {}


class BloqueadoPorRobots(Exception):
    pass


def _regras_para_todos(linhas):
    """Regras Allow/Disallow dos grupos "User-agent: *", como (permite, padrão, regex)."""
    regras, agentes, em_regras = [], set(), False
    for linha in linhas:
        campo, _, valor = linha.split("#", 1)[0].partition(":")
        campo, valor = campo.strip().lower(), valor.strip()
        if campo == "user-agent":
            if em_regras:
                agentes, em_regras = set(), False
            agentes.add(valor)
        elif campo in ("allow", "disallow"):
            em_regras = True
            if "*" in agentes and valor:
                regex = re.escape(valor).replace(r"\*", ".*")
                regex = regex[:-2] + "$" if regex.endswith(r"\$") else regex
                regras.append((campo == "allow", valor, re.compile(regex)))
    return regras


class RegrasRobots(RobotFileParser):
    """O RobotFileParser lê o Crawl-delay mas não entende curingas. A permissão segue
    a RFC 9309, ou seja, vale a regra mais longa que casa (Allow ganha no empate) e
    "*" e "$" funcionam. Ex.: a UCS libera /etc/revistas/* e bloqueia o resto."""

    def parse(self, linhas):
        super().parse(linhas)
        self.regras = _regras_para_todos(linhas)

    def can_fetch(self, agente, url):
        u = urlparse(url)
        caminho = (u.path or "/") + (f"?{u.query}" if u.query else "")
        casam = [(len(padrao), permite) for permite, padrao, regex in self.regras if regex.match(caminho)]
        return max(casam)[1] if casam else True


def permitido(url):
    """Respeita o robots.txt do site (regras para todos os robôs). Sem robots.txt
    (404) ou sem como lê-lo, a leitura é permitida."""
    u = urlparse(url)
    base = f"{u.scheme}://{u.netloc}"
    if base not in _robots:
        regras = RegrasRobots()
        try:
            r = requests.get(base + "/robots.txt", headers=UA, timeout=15)
            regras.parse(r.text.splitlines() if r.status_code == 200 else [])
        except Exception:  # rede, resposta estranha: sem regras
            regras.parse([])
        _robots[base] = regras
    return _robots[base].can_fetch("*", url)


def esperar_vez(url):
    """Intervalo mínimo entre requisições ao mesmo site; vale o Crawl-delay do
    robots.txt quando o site pede mais (ex.: SBM, 10 s)."""
    u = urlparse(url)
    site, regras = u.netloc, _robots.get(f"{u.scheme}://{u.netloc}")
    pedido = (regras.crawl_delay("*") if regras else None) or 0
    intervalo = max(INTERVALO, min(float(pedido), 30.0))
    falta = intervalo - (time.monotonic() - _ultimo_pedido.get(site, -intervalo))
    if falta > 0:
        time.sleep(falta)
    _ultimo_pedido[site] = time.monotonic()


def baixar(url, tentativas=3, aceita=None):
    """Baixa a página (até MAX_BYTES). O gov.br às vezes derruba a conexão: tenta de novo."""
    if url.startswith("file:"):  # usado nos testes locais
        return (RAIZ / url[5:]).read_bytes()
    if not re.match(r"https?://", url):
        raise ValueError(f"endereço recusado (só http/https): {url[:60]}")
    if not permitido(url):
        raise BloqueadoPorRobots(f"bloqueado pelo robots.txt: {url[:80]}")
    for n in range(tentativas):
        esperar_vez(url)
        try:
            with requests.get(url, headers=dict(UA, Accept=aceita) if aceita else UA,
                              timeout=25, stream=True) as r:
                r.raise_for_status()
                if int(r.headers.get("Content-Length") or 0) > MAX_BYTES:
                    raise ValueError(f"arquivo grande demais ({int(r.headers['Content-Length']) // 2**20} MB)")
                partes, total = [], 0
                for pedaco in r.iter_content(65536):
                    total += len(pedaco)
                    if total > MAX_BYTES:
                        raise ValueError(f"arquivo grande demais (mais de {MAX_BYTES // 2**20} MB)")
                    partes.append(pedaco)
                return b"".join(partes)
        except requests.RequestException:
            if n == tentativas - 1:
                raise
            time.sleep(5 * (n + 1))


def titulo_do_cartao(a):
    """Para links do tipo "Acessar": usa o título (h1 a h6) do cartão em volta,
    do nível mais próximo do link. Se o primeiro título for uma sigla curta
    ("RBCC 2027"), junta com o seguinte ("Reunião Brasileira de Citogenética")."""
    no = a.parent
    for _ in range(6):
        if no is None:
            break
        textos = [t for t in (limpar(h.get_text(" "))
                              for h in no.find_all(["h1", "h2", "h3", "h4", "h5", "h6"])) if t]
        if textos:
            titulo = textos[0] if len(textos[0]) >= 20 or len(textos) == 1 else " – ".join(textos[:2])
            if len(titulo) >= 20:
                return titulo
        no = no.parent
    return ""


def coletar_html(fonte):
    sopa = BeautifulSoup(baixar(fonte["url"]), "html.parser")
    padrao = fonte.get("padrao_link")
    candidatos = {}  # link -> (âncora, título)
    for a in sopa.find_all("a", href=True):
        titulo = limpar(a.get_text(" "))
        link = urljoin(fonte["url"], a["href"]).split("#")[0]
        if padrao and len(titulo) < 20 and re.search(padrao, link):
            titulo = titulo_do_cartao(a)
        if len(titulo) < 20 or link in candidatos:
            continue
        if padrao:
            if not re.search(padrao, link):
                continue
        elif not GERAL.search(norm(titulo)):
            continue
        candidatos[link] = (a, titulo)
    ancoras = {id(a) for a, _ in candidatos.values()}
    itens = []
    for link, (a, titulo) in candidatos.items():
        # Contexto: sobe na árvore para pegar a linha de "Inscrições: ... a ...",
        # mas para antes de alcançar um bloco que contenha outra oportunidade.
        contexto, no = titulo, a.parent
        for _ in range(4):
            if no is None:
                break
            bloco = limpar(no.get_text(" "))
            outras = any(id(x) in ancoras and x is not a for x in no.find_all("a", href=True))
            if len(bloco) > 600 or outras:
                break
            contexto, no = bloco, no.parent
        if fonte.get("contexto_seguinte"):  # cronograma logo abaixo do link (ex.: FAPERJ)
            contexto = limpar(contexto + ". " + texto_seguinte(a, ancoras))
        itens.append({"titulo": titulo, "link": link, "contexto": contexto})
    return itens


def texto_seguinte(a, ancoras, limite=1500):
    """Texto depois do link até o próximo item da lista (ou "limite" caracteres)."""
    partes = []
    for t in a.find_all_next(string=True):
        if any(id(p) in ancoras for p in t.parents) and a not in t.parents:
            break
        if a not in t.parents and limpar(t):
            partes.append(limpar(t))
        if sum(len(x) for x in partes) > limite:
            break
    return " ".join(partes)


def secao(sopa, titulo_rx):
    """Trechos de texto da seção cujo título (h1 a h6, strong ou b) bate com
    titulo_rx (sem acento), até o próximo título do mesmo tipo. Lista vazia se
    não houver."""
    for h in sopa.find_all(["h1", "h2", "h3", "h4", "h5", "h6", "strong", "b"]):
        if not re.search(titulo_rx, norm(h.get_text(" "))):
            continue
        partes = []
        for irmao in h.find_all_next(string=True):
            pai = irmao.parent
            if pai is not h and pai.name == h.name and limpar(irmao):
                break
            if pai is not h and limpar(irmao):
                partes.append(limpar(irmao))
            if sum(len(x) for x in partes) > 3000:
                break
        return partes
    return []


def coletar_pagina_evento(fonte):
    """Evento anual com página própria por edição (ex.: "XI ENEI 2027" no menu
    Eventos da ABEIN). Na listagem ("url"), pega os links que batem com
    "padrao_link" e trazem um ano igual ou posterior ao atual; em cada página,
    lê o título, a seção "Datas importantes" (prazo) e as áreas temáticas."""
    sopa = BeautifulSoup(baixar(fonte["url"]), "html.parser")
    paginas = {}
    for a in sopa.find_all("a", href=True):
        link = urljoin(fonte["url"], a["href"]).split("#")[0]
        texto = limpar(a.get_text(" "))
        anos = [int(x) for x in re.findall(r"20\d{2}", link + " " + texto)]
        if re.search(fonte["padrao_link"], link) and anos and max(anos) >= HOJE.year:
            paginas.setdefault(link, texto)
    itens = []
    for link, texto in paginas.items():
        pagina = BeautifulSoup(baixar(link), "html.parser")
        h1 = pagina.find("h1")
        titulo = limpar(h1.get_text(" ")) if h1 else texto
        if len(titulo) < 8:
            titulo = texto or limpar(pagina.title.get_text(" ") if pagina.title else "")
        datas = secao(pagina, r"datas importantes|cronograma|prazos")
        areas = secao(pagina, r"areas tematicas|eixos tematicos")
        # Prazo de quem apresenta trabalho: só as linhas de submissão (com a
        # seguinte, quando a data vem numa célula separada). Sem elas, todas as
        # datas (extrair_prazo julga cada uma pelo rótulo que a antecede).
        sub = [i for i, t in enumerate(datas) if "submiss" in norm(t)]
        if sub:
            datas = [datas[j] for i in sub for j in (i, i + 1) if j < len(datas)]
        contexto = ". ".join(x for x in [" ".join(datas), "Áreas temáticas: " + "; ".join(areas) if areas else ""] if x)
        itens.append({"titulo": titulo, "link": link, "contexto": contexto or titulo})
    return itens


def data_do_feed(entrada):
    """Data que o feedparser não entendeu. Alguns OJS escrevem "%2026-%11-%14UTC"
    (um "%" antes de cada parte): tira os "%" e lê o AAAA-MM-DD do começo."""
    for campo in ("published", "updated"):
        m = re.match(r"\s*(\d{4})-(\d{2})-(\d{2})", (entrada.get(campo) or "").replace("%", ""))
        if m:
            return "-".join(m.groups())
    return ""


def coletar_rss(fonte):
    feed = feedparser.parse(baixar(fonte["url"]))
    if feed.bozo and not feed.entries:
        raise RuntimeError(f"feed ilegível: {feed.bozo_exception}")
    itens = []
    for e in feed.entries:
        resumo = BeautifulSoup(e.get("summary", ""), "html.parser").get_text(" ")
        quando = e.get("published_parsed") or e.get("updated_parsed")
        publicado = time.strftime("%Y-%m-%d", quando) if quando else data_do_feed(e)
        itens.append({"titulo": limpar(e.get("title")), "link": e.get("link"),
                      "contexto": limpar(e.get("title", "") + " " + resumo)[:600],
                      "publicado": publicado})
    return [i for i in itens if i["titulo"] and i["link"]]


def coletar_wordpress(fonte):
    """Sites WordPress com a API aberta (wp-json/wp/v2/posts): título, endereço,
    data e resumo de cada post, em JSON (ex.: FAPEAL, categorias de editais)."""
    posts = json.loads(baixar(fonte["url"], aceita="application/json"))
    itens = []
    for p in posts if isinstance(posts, list) else []:
        titulo = limpar(html.unescape(BeautifulSoup((p.get("title") or {}).get("rendered", ""), "html.parser").get_text(" ")))
        resumo = limpar(BeautifulSoup((p.get("excerpt") or {}).get("rendered", ""), "html.parser").get_text(" "))
        itens.append({"titulo": titulo, "link": p.get("link"), "publicado": (p.get("date") or "")[:10],
                      "contexto": limpar(titulo + " " + resumo)[:600]})
    return [i for i in itens if len(i["titulo"]) >= 10 and i["link"]]


def coletar_plone(fonte):
    """Sites Plone com API aberta (ex.: editais.ufal.br). A url é a da busca
    "++api++/@search", que devolve JSON com título, endereço e data de publicação."""
    dados = json.loads(baixar(fonte["url"], aceita="application/json"))
    itens = []
    for i in dados.get("items", []):
        titulo, descricao = limpar(i.get("title")), limpar(i.get("description"))
        pub = (i.get("effective") or "")[:10]
        partes = [titulo, descricao if descricao != titulo else "",
                  f"Publicado em {pub[8:10]}/{pub[5:7]}/{pub[:4]}" if pub else ""]
        itens.append({"titulo": titulo, "link": i.get("@id"), "publicado": pub,
                      "contexto": " ".join(p for p in partes if p)[:600]})
    return [i for i in itens if len(i["titulo"]) >= 10 and i["link"]]


def coletar_blocos(fonte):
    """Listas em que cada oportunidade é um bloco (cartão) com título, datas e
    link: "seletor_item" acha os blocos (CSS), "seletor_titulo" o título dentro
    de cada um. O link é o do próprio bloco (se ele for um <a>) ou o primeiro
    <a> do bloco cujo texto bate com "texto_link" (sem acento); sem
    "texto_link", o primeiro <a>. O contexto é o texto do bloco inteiro.
    "digito_imagem" (opcional) troca imagens de algarismos pelo algarismo
    (ex.: FCT, que desenha o dia do prazo com um SVG por dígito)."""
    sopa = BeautifulSoup(baixar(fonte["url"]), "html.parser")
    if fonte.get("digito_imagem"):  # "3" e "0" lado a lado viram "30"
        digitos = [(img, re.search(fonte["digito_imagem"], img["src"])) for img in sopa.find_all("img", src=True)]
        digitos = [(img, m.group(1)) for img, m in digitos if m]
        for n, (img, d) in enumerate(digitos):
            anterior = digitos[n - 1][0] if n else None
            if anterior is not None and img.find_previous_sibling("img") is anterior:
                continue  # já entrou no número do anterior
            numero, irmao = d, img.find_next_sibling("img")
            while irmao is not None and any(irmao is x for x, _ in digitos):
                numero += next(dd for x, dd in digitos if x is irmao)
                irmao = irmao.find_next_sibling("img")
            img.insert_before(numero)
        for img, _ in digitos:
            img.decompose()
    itens, vistos = [], set()
    for bloco in sopa.select(fonte["seletor_item"]):
        no_titulo = bloco.select_one(fonte["seletor_titulo"]) if fonte.get("seletor_titulo") else bloco
        titulo = limpar(no_titulo.get_text(" ")) if no_titulo else ""
        if bloco.name == "a" and bloco.get("href"):
            a = bloco
        else:
            links = bloco.find_all("a", href=True)
            rx = fonte.get("texto_link")
            a = next((x for x in links if not rx or re.search(rx, norm(x.get_text(" ")))), None)
        if not a or len(titulo) < 10:
            continue
        link = urljoin(fonte["url"], a["href"]).split("#")[0]
        if link in vistos:
            continue
        vistos.add(link)
        itens.append({"titulo": titulo, "link": link, "contexto": limpar(bloco.get_text(" "))[:1500]})
    return itens


NUXT_EMBRULHO = {"Reactive", "ShallowReactive", "Ref", "ShallowRef", "EmptyRef", "EmptyShallowRef"}


def dados_nuxt(texto_html):
    """Objetos do bloco __NUXT_DATA__ (sites em Nuxt, como o da FAPEMIG, que
    montam a página no navegador). O bloco é uma lista em que cada valor aponta
    para outros pelo índice; aqui os índices são trocados pelos valores."""
    no = BeautifulSoup(texto_html, "html.parser").find("script", id="__NUXT_DATA__")
    if not no or not no.string:
        raise RuntimeError("página sem __NUXT_DATA__ (o site pode ter mudado)")
    lista = json.loads(no.string)

    def valor(i, fundo=0):
        v = lista[i] if isinstance(i, int) and 0 <= i < len(lista) else i
        if fundo > 15:
            return None
        if isinstance(v, dict):
            return {k: valor(x, fundo + 1) for k, x in v.items()}
        if isinstance(v, list):
            if v and isinstance(v[0], str) and v[0] in NUXT_EMBRULHO:
                return valor(v[1], fundo + 1) if len(v) > 1 else None
            return [valor(x, fundo + 1) for x in v]
        return v
    return [valor(n) for n, v in enumerate(lista) if isinstance(v, dict)]


def reais(numero):
    """80000000.00 -> "R$ 80.000.000,00"."""
    try:
        return "R$ " + f"{float(numero):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    except (TypeError, ValueError):
        return ""


def coletar_nuxt(fonte):
    """Chamadas da FAPEMIG: a listagem é montada no navegador, mas os dados vêm
    na própria página (__NUXT_DATA__). Pega as chamadas com status "aberta";
    o link é "link_modelo" com o slug de cada uma."""
    chamadas = {}
    for o in dados_nuxt(baixar(fonte["url"])):
        if not (o.get("cronograma") is not None and o.get("slug") and o.get("titulo")):
            continue
        if norm(str(o.get("status_chamada"))) != "aberta":
            continue
        fim = str(o.get("data_fim_submissao") or "")[:10]
        prazo = f"Submissão de propostas até {fim[8:10]}/{fim[5:7]}/{fim[:4]}. " if re.match(r"\d{4}-\d{2}-\d{2}", fim) else ""
        partes = [prazo, f"Valor global de {reais(o['valor'])}. " if o.get("valor") else "",
                  BeautifulSoup(str(o.get("descricao_chamada") or ""), "html.parser").get_text(" "),
                  "Quem pode participar: " + BeautifulSoup(str(o.get("quem_pode_participar") or ""), "html.parser").get_text(" ")]
        chamadas[o["slug"]] = {"titulo": limpar(o["titulo"]), "link": fonte["link_modelo"].format(slug=o["slug"]),
                               "contexto": limpar(" ".join(partes))[:1500],
                               "publicado": str(o.get("data_publicacao") or "")[:10]}
    return list(chamadas.values())


# Datas por extenso que a DATA não pega: "January 6, 2027", "8 September 2027",
# "6th January 2027" e "30 dez 2027" (sem o "de"). Viram dd/mm/aaaa.
MES_EN = {"jan": 1, "feb": 2, "fev": 2, "mar": 3, "apr": 4, "abr": 4, "may": 5, "mai": 5, "jun": 6, "jul": 7,
          "aug": 8, "ago": 8, "sep": 9, "set": 9, "oct": 10, "out": 10, "nov": 11, "dec": 12, "dez": 12}
_MES_EN = r"(january|february|march|april|may|june|july|august|september|sept|october|november|december|" \
          r"jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?"
_MES_DIA_ANO = re.compile(r"\b" + _MES_EN + r" (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b")
_DIA_MES_ANO = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)? (" + "|".join(MES_EN) + r")[a-z]*\.?,? (\d{4})\b")


def datas_por_extenso(texto):
    """Texto já normalizado, com as datas por extenso trocadas por dd/mm/aaaa."""
    def mes_dia_ano(m):
        return f"{int(m.group(2)):02d}/{MES_EN[m.group(1)[:3]]:02d}/{m.group(3)}"

    def dia_mes_ano(m):
        return f"{int(m.group(1)):02d}/{MES_EN[m.group(2)]:02d}/{m.group(3)}"
    return _DIA_MES_ANO.sub(dia_mes_ano, _MES_DIA_ANO.sub(mes_dia_ano, texto))


PRAZO_PROGRAMA = re.compile(r"deadline|closing date|applications? (close|due)|apply by|prazo|data[- ]limite|"
                            r"inscric|submiss|candidatura")
ABERTURA = re.compile(r"launch|opening|opens|abertura|lancamento|publicacao da chamada")


def datas_do_programa(texto):
    """Prazos e aberturas numa página de programa (texto normalizado, datas já
    em dd/mm/aaaa). O rótulo de cada data é o texto antes dela ("Deadline:
    January 6, 2027") ou, se a data vier seguida de dois-pontos ou travessão,
    o texto depois ("8 September 2027: deadline for submitting proposals")."""
    prazos, aberturas = [], []
    achados = list(DATA.finditer(texto))
    for n, m in enumerate(achados):
        data = montar_data(m.groups())
        if not data:
            continue
        depois_fim = achados[n + 1].start() if n + 1 < len(achados) else len(texto)
        depois = texto[m.end():min(depois_fim, m.end() + 100)]
        # Vale o termo mais perto da data: o último antes dela ou o primeiro depois.
        if re.match(r"\s*(\(tbc\)\s*)?[:–-]", depois):
            rotulo, perto = re.split(r"[.;]\s", depois)[0], min
        else:
            inicio = max(achados[n - 1].end() if n else 0, m.start() - 120)
            rotulo, perto = re.split(r"[.;]\s", texto[inicio:m.start()].rstrip(" .:;-"))[-1], max
        termos = [(x.start(), "prazo") for x in PRAZO_PROGRAMA.finditer(rotulo)] + \
                 [(x.start(), "abertura") for x in ABERTURA.finditer(rotulo)] + \
                 [(x.start(), "outra") for x in OUTRA_ETAPA.finditer(rotulo)]
        if termos:
            qual = perto(termos)[1]
            (prazos if qual == "prazo" else aberturas if qual == "abertura" else []).append(data)
    return prazos, aberturas


def coletar_programa(fonte):
    """Página única de um programa (bolsa no exterior, por exemplo), sem lista
    de editais. Vira um item só quando a chamada está aberta: a página diz isso
    ("aberto", regex opcional) ou traz um prazo futuro sem abertura futura. O
    título é o "titulo" da fonte (ou o h1) e o link é a própria página.
    Chamada ainda não aberta ou sem prazo devolve lista vazia, sem erro."""
    sopa = BeautifulSoup(baixar(fonte["url"]), "html.parser")
    for lixo in sopa(["script", "style", "nav", "header", "footer", "noscript"]):
        lixo.decompose()
    texto = limpar(sopa.get_text(" "))
    plano = datas_por_extenso(norm(texto))
    prazos, aberturas = datas_do_programa(plano)
    futuros = sorted(d for d in prazos if d >= HOJE)
    aberto = bool(fonte.get("aberto") and re.search(fonte["aberto"], plano))
    if not futuros or (not aberto and any(d > HOJE for d in aberturas)):
        return []
    h1 = sopa.find("h1")
    titulo = fonte.get("titulo") or (limpar(h1.get_text(" ")) if h1 else fonte["nome"])
    resumo = texto[:1200]
    return [{"titulo": titulo, "link": fonte["url"],
             "contexto": f"Inscrições até {futuros[0].strftime('%d/%m/%Y')}. {resumo}"}]


_aviso_pdf = []


def texto_pdf(bruto, paginas=30):
    """Texto das primeiras páginas de um PDF; vazio se não der para ler."""
    if PdfReader is None:
        if not _aviso_pdf:
            print("aviso: pypdf não instalado, PDFs dos editais não serão lidos "
                  "(pip install -r requirements.txt)", file=sys.stderr)
            _aviso_pdf.append(1)
        return ""
    try:
        leitor = PdfReader(io.BytesIO(bruto))
        return limpar(" ".join(p.extract_text() or "" for p in leitor.pages[:paginas]))
    except Exception:  # PDF corrompido, protegido ou só com imagem
        return ""


def detalhar(link, plone=False):
    """Lê a página do edital. Devolve {"texto", "documentos": [(título, endereço)]},
    em que documentos são os arquivos anexos; None se a página não abrir."""
    if plone:
        return detalhar_plone(link)
    vazio = {"texto": "", "documentos": []}
    if re.search(r"\.(docx?|xlsx?|odt|zip)$", link.split("?")[0], re.I):
        return vazio
    try:
        bruto = baixar(link, tentativas=1)
    except Exception:
        return None
    if bruto[:5] == b"%PDF-":
        return {"texto": texto_pdf(bruto), "documentos": []}
    sopa = BeautifulSoup(bruto, "html.parser")
    for lixo in sopa(["script", "style", "nav", "header", "footer", "aside", "form"]):
        lixo.decompose()
    no = next((n for n in map(sopa.select_one, ("main article", "article", "#content", "main"))
               if n and len(n.get_text(" ", strip=True)) > 200), None)
    if no is None:
        no = sopa.select_one("main") or sopa.select_one("article") or sopa
        texto = ""
    else:
        texto = limpar(no.get_text(" "))[:20000]
    documentos = [(limpar(a.get_text(" ")), urljoin(link, a["href"]))
                  for a in no.find_all("a", href=True)
                  if re.search(r"\.pdf\b|display-file|@@download", a["href"], re.I)]
    return {"texto": texto, "documentos": documentos}


def detalhar_plone(link):
    """Editais em sites Plone (ex.: editais.ufal.br) pela API: a página é montada
    por JavaScript, mas a API traz descrição e a lista de arquivos (edital,
    retificações, resultados), cada um com título e descrição."""
    api = re.sub(r"^(https?://[^/]+)/", r"\1/++api++/", link)
    try:
        dados = json.loads(baixar(api, tentativas=1, aceita="application/json"))
    except Exception:
        return None
    partes, documentos = [dados.get("title"), dados.get("description")], []
    for item in dados.get("items", []):
        partes += [item.get("title"), item.get("description")]
        documentos.append((limpar(item.get("title")), item["@id"] + "/@@download/file"))
    # ". " separa as partes: a data de um arquivo não se mistura com o título do próximo
    return {"texto": ". ".join(limpar(p) for p in partes if p), "documentos": documentos}


def ler_documentos(documentos, maximo=3):
    """Texto dos PDFs de edital, retificação ou prorrogação anexos à página. Se
    nenhum título parece edital (na UFAL o arquivo costuma ter o nome da seleção),
    lê o primeiro anexo que não seja resultado."""
    escolhidos = [d for d in documentos if DOC_EDITAL.search(norm(d[0]))][:maximo]
    if not escolhidos:
        escolhidos = [d for d in documentos if not DOC_ENCERRADO.search(norm(d[0]))][:1]
    textos = []
    for titulo, url in escolhidos:
        try:
            bruto = baixar(url, tentativas=1)
        except Exception:
            continue
        if bruto[:5] == b"%PDF-":
            textos.append(texto_pdf(bruto))
    return ". ".join(t for t in textos if t)


def montar_data(grupos):
    d, m, a, d2, m2, a2, d3, mes, a3 = grupos
    try:
        if d:
            return dt.date(int(a) + (2000 if len(a) == 2 else 0), int(m), int(d))
        if d2:
            return dt.date(int(a2), int(m2), int(d2))
        return dt.date(int(a3), MESES.index(mes) + 1, int(d3))
    except ValueError:
        return None


def rotulo_do_trecho(trecho):
    """"forte", "fraco" ou None para o texto que antecede uma data. Olha só a
    última oração: em "resultado da análise de currículo e inscrição. 19/11" a
    data é de resultado, não de inscrição."""
    if NAO_PRAZO.search(trecho):
        return None
    oracao = re.split(r"[.;]\s", trecho.rstrip(" .:;-"))[-1]
    if OUTRA_ETAPA.search(oracao):
        return None
    if PRAZO_FORTE.search(oracao):
        return "forte"
    if PRAZO_FRACO.search(oracao):
        return "fraco"
    return None


def extrair_prazo(contexto):
    """Maior data ligada a inscrição ou submissão; na falta, a "prazo" ou "até".
    Datas de publicação não contam. É uma estimativa: confira no edital."""
    texto, achadas = datas_por_extenso(norm(contexto)), {"forte": [], "fraco": []}
    fim_anterior, rotulo_anterior = None, None
    for achado in DATA.finditer(texto):
        data = montar_data(achado.groups())
        if fim_anterior is not None and CONTINUA.fullmatch(texto[fim_anterior:achado.start()]):
            rotulo = rotulo_anterior  # segunda ponta de um período
        else:
            inicio = achado.start() - 90
            if fim_anterior is not None:
                inicio = max(inicio, fim_anterior)
            rotulo = rotulo_do_trecho(texto[max(0, inicio):achado.start()])
        if data and rotulo:
            achadas[rotulo].append(data)
        fim_anterior, rotulo_anterior = achado.end(), rotulo
    datas = achadas["forte"] or achadas["fraco"]
    return max(datas).isoformat() if datas else None


def antigo(titulo, prazo, link=""):
    """Sem prazo conhecido e com ano anterior no título (ex.: "Edital 02/2023").
    Sem ano no título, vale o ano do endereço (ex.: ".../2024/02/..."). O título
    manda porque edital antigo republicado ganha endereço novo (ex.: "Edital
    Fapeal Nº5/2024" em .../2026/01/...)."""
    anos = [int(x) for x in ANO.findall(titulo or "")]
    if not anos:
        anos = [int(x) for x in re.findall(r"/(20\d{2})/\d{2}/", link or "")]
    return not prazo and bool(anos) and max(anos) < HOJE.year


def _padrao(termo):
    """Termo de classificacao.yaml como expressão: palavras inteiras, qualquer
    espaço entre elas, e "*" no fim para início de palavra."""
    t = r"\s+".join(re.escape(p) for p in norm(str(termo)).split())
    return t[:-2] + r"\w*" if t.endswith(r"\*") else t + r"\b"


# Em que tipos cada marcador faz sentido (ver classificacao.yaml).
MARCADOR_TIPOS = {"submissao": {"evento", "competicao"}, "fomento-evento": {"fomento", "bolsa"}}


def marcadores_do_item(texto, tipo, classif):
    """Etiquetas do item (texto já normalizado), em ordem alfabética. Num evento,
    "chamada de artigos" quer dizer que ele recebe trabalhos (não é revista)."""
    achados = {nome for nome, rx in classif.get("marcadores", {}).items() if rx.search(texto)}
    if tipo in MARCADOR_TIPOS["submissao"] and "chamada-artigos" in achados:
        achados = (achados - {"chamada-artigos"}) | {"submissao"}
    return sorted(nome for nome in achados if tipo in MARCADOR_TIPOS.get(nome, {tipo}))


# Tipos que já dizem o público (somados ao que o texto disser). Seleção de
# mestrado ou doutorado interessa a quem está terminando a graduação.
PUBLICO_DO_TIPO = {"estagio": {"graduacao"}, "pos-graduacao": {"graduacao"}}
PUBLICOS = ("graduacao", "iniciacao-cientifica", "mestrado", "doutorado", "pos-doutorado",
            "pesquisador", "tecnico", "extensao", "instituicao")
POS_JUNTO = re.compile(r"\bpos[\s-]+(doutorado|doutoral|graduacao|graduand\w*)")


# Eventos, chamadas de revistas e prêmios são para todos: o filtro não os esconde.
TIPOS_PARA_TODOS = {"evento", "publicacao", "competicao"}


def publico_do_item(texto, tipo, classif, fonte=None):
    """Para quem é (ver PUBLICOS e "publico" em classificacao.yaml), pelo texto já
    normalizado. Lista vazia: público não identificado (aparece para todos).
    Edital de fomento sem público no texto usa o "publico_padrao" da fonte
    (ex.: chamadas do CNPq e das FAPs são para pesquisadores)."""
    if tipo in TIPOS_PARA_TODOS:
        return []
    t = POS_JUNTO.sub(lambda m: "pos" + m.group(1), texto)
    achados = {nome for nome, rx in classif.get("publico", {}).items() if rx.search(t)}
    achados |= PUBLICO_DO_TIPO.get(tipo, set())
    if not achados and tipo == "fomento" and (fonte or {}).get("publico_padrao"):
        achados = set((fonte or {})["publico_padrao"])
    return [p for p in PUBLICOS if p in achados]


# ---------------------------------------------------- campos lidos no edital
# Descartes que valem para todas as fontes (título sem acento e minúsculo):
# resultados, retificações soltas e notícias que não abrem chamada.
DESCARTE = re.compile(
    r"^(resultado|homologac|errata|retificac|aditivo|termo aditivo|convocac|lista de|gabarito)|"
    r"\bresultado (final|preliminar|parcial|definitivo)\b|"
    r"\b(conquista(m)?|reconhece(m)?|parabeniza|homenage|premiad[oa]s|vencedor(es|as)?|"
    r"celebra|comemora|visita)\b")

VALOR = re.compile(
    r"((?:ate|de ate|no valor (?:de|total de)|valor (?:mensal|global|total|maximo)?\s*(?:de|:)?|"
    r"bolsas? (?:mensa(?:l|is) )?(?:de|no valor de))\s*)?"
    r"\b(r\$|us\$|u\$|eur|usd)\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?|\d+(?:,\d+)?)"
    r"(\s*(?:mil|milhoes|milhao|bilhao|bilhoes)\b)?"
    r"(\s*(?:mensais|por mes|ao mes|/mes|mensal))?")
MOEDA = {"r$": "R$", "us$": "US$", "u$": "US$", "usd": "US$", "eur": "€"}


def valor_do_texto(texto):
    """Primeiro valor em dinheiro com cara de bolsa ou de apoio ("R$ 2.100,00/mês",
    "até R$ 200 mil"). Texto original ou normalizado. None se não houver."""
    t = norm(texto.replace("€", " eur "))
    # Primeiro o valor por pessoa ou projeto (mensal, "até", "bolsa de"); o orçamento
    # global da chamada (ex.: "R$ 20.000.000,00") só vale se não houver outro.
    achados = list(VALOR.finditer(t))
    achados.sort(key=lambda m: not (m.group(5) or (m.group(1) and re.search(r"ate|bolsa", m.group(1)))))
    for m in achados:
        prefixo, moeda, numero, escala, mensal = m.groups()
        antes = re.split(r"[.;]\s", t[max(0, m.start() - 40):m.start()])[-1]
        if re.search(r"taxa|inscricao|multa|\bgru\b", antes):
            continue  # taxa de inscrição não é o valor da bolsa
        digitos = re.sub(r"\D", "", numero.split(",")[0])
        if not escala and digitos and int(digitos) < 100:
            continue  # taxa de inscrição, R$ 50 etc.
        partes = ["até " if prefixo and "ate" in prefixo else "", MOEDA.get(moeda, moeda.upper()), " ",
                  numero.replace(" ", "."), (" " + {"milhoes": "milhões", "milhao": "milhão",
                                                     "bilhoes": "bilhões", "bilhao": "bilhão"}.get(escala.strip(), escala.strip())) if escala else "",
                  "/mês" if mensal else ""]
        return "".join(partes)
    return None


# Objetivo do edital: a frase depois de "tem por objetivo/objeto", "destina-se a"...
# Edital de órgão público é ato oficial; mesmo assim guardamos só um resumo
# curto (sem o começo burocrático) e mandamos ler o edital.
OBJETO = re.compile(
    r"\b(?:tem (?:como|por) (?:objetivo|objeto|finalidade|proposito)|"
    r"(?:objetivo|objeto|finalidade) (?:deste|desta|do presente|da presente|do|da) "
    r"(?:edital|chamada|chamamento|programa|selecao|concurso|premio)\s*(?:e|:)|"
    r"(?:objetivo|objeto|finalidade)\s*:|destina-se a|tem a finalidade de)\s+(.{30,}?)(?:[.;](?:\s|$)|$)")


def norm_fixo(texto):
    """norm() caractere a caractere, com o mesmo tamanho do texto (o que some vira
    espaço): a posição achada no texto normalizado vale no original."""
    return "".join((norm(c)[:1] or " ") for c in texto)


def objeto_do_texto(texto_original):
    """Uma frase curta (até ~200 caracteres) sobre o que a chamada apoia, a partir
    do texto da página ou do PDF (texto original, com acentos). None se não achar."""
    plano = limpar(texto_original)[:30000]
    m = OBJETO.search(norm_fixo(plano))
    if not m:
        return None
    frase = limpar(plano[m.start(1):m.end(1)]).strip(" ,:;-")
    if re.match(r"(?i)objetiv|\d", frase):
        return None  # pegou um título de seção ("Objetivos do Programa..."), não a frase
    if len(frase) > 200:
        frase = frase[:200].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return frase[0].upper() + frase[1:] if frase else None


# Restrições comuns, com texto nosso (curto). Ordem = prioridade de exibição.
ELEGIBILIDADE = [
    (r"vinculo (empregaticio|formal|funcional) com (instituic|ies|ict|universidade)|vinculad[oa]s? a (instituic|ies|ict)",
     "Exige vínculo com instituição de ensino ou pesquisa"),
    (r"titulo de doutor|doutorado concluido|ser doutor|possuir (o titulo de )?doutorado", "Exige título de doutor"),
    (r"titulo de mestre|mestrado concluido", "Exige título de mestre"),
    (r"bolsistas? de produtividade|bolsa pq", "Para bolsistas de produtividade"),
    (r"instituic\w* estrangeir|universidade estrangeir|no exterior", "Envolve instituição estrangeira"),
    (r"residente[s]? (no|na|em) (estado|alagoas|sergipe|paraiba|pernambuco|bahia|ceara)|sediad[oa]s? (no|na|em) (estado|alagoas|sergipe|paraiba|pernambuco|bahia|ceara)",
     "Só para quem é do estado da fonte"),
    (r"matriculad[oa]s? (regularmente )?(em|no|na) (curso|programa)", "Exige matrícula em curso ou programa"),
    (r"acoes afirmativas|pessoas negras|pretos e pardos|indigenas|quilombolas|pessoas com deficiencia",
     "Tem vagas ou critérios de ações afirmativas"),
    (r"exclusivamente (para )?mulheres|cientistas mulheres", "Voltada a mulheres"),
    (r"idade (maxima|limite)|ate \d{2} anos de idade|menos de \d{2} anos", "Tem limite de idade"),
]
ELEGIBILIDADE = [(re.compile(rx), nota) for rx, nota in ELEGIBILIDADE]


def elegibilidade_do_texto(texto):
    """Até duas notas curtas sobre restrições (texto já normalizado)."""
    notas = [nota for rx, nota in ELEGIBILIDADE if rx.search(texto)]
    return " · ".join(notas[:2]) or None


# Ficha do edital: taxa de inscrição, isenção e duração (texto já normalizado).
_DINHEIRO = r"(r\$|us\$|usd|eur)\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?|\d+(?:,\d+)?)"
TAXA = re.compile(r"\btaxas? (?:de )?(?:inscricao|participacao|submissao)\b[^.;]{0,40}?" + _DINHEIRO)
GRATUITA = re.compile(r"\binscric\w* (?:e |sao |sera |serao |totalmente )?(?:gratuitas?|sem custo)|"
                      r"\bnao (?:ha|havera|sera cobrada) (?:cobranca de )?taxa de inscricao|"
                      r"\bsem (?:cobranca de )?taxa de inscricao|\bno (?:registration|submission) fee|free of charge")
ISENCAO = re.compile(r"\bisencao (?:da |de |do pagamento da )?taxa|\bpedido de isencao|\bfee waiver")
DURACAO = re.compile(r"\b(?:vigencia|duracao|prazo de execucao|periodo de execucao)(?! (?:deste|desta|do|da) "
                     r"(?:edital|chamada|concurso|selecao))[^.;]{0,40}?\b(ate |no maximo |maximo de |de )?"
                     r"(\d{1,2})\s*(?:\([^)]{0,30}\)\s*)?(meses|mes|anos?)\b")
TIPOS_COM_DURACAO = {"bolsa", "fomento", "pos-graduacao", "estagio"}


def ficha_do_texto(texto, tipo=None):
    """{"taxa", "isencao", "duracao"} achados no texto do edital (normalizado),
    só com o que foi encontrado. None se nada. A taxa é "gratuita" ou o valor."""
    ficha = {}
    m = TAXA.search(texto)
    if m:
        ficha["taxa"] = MOEDA.get(m.group(1), m.group(1).upper()) + " " + m.group(2).replace(" ", ".")
    elif GRATUITA.search(texto):
        ficha["taxa"] = "gratuita"
    if ISENCAO.search(texto) and ficha.get("taxa") != "gratuita":
        ficha["isencao"] = True
    if tipo in TIPOS_COM_DURACAO:
        d = DURACAO.search(texto)
        if d and 0 < int(d.group(2)) <= (10 if d.group(3).startswith("ano") else 72):
            unidade = {"mes": "mês", "meses": "meses", "ano": "ano", "anos": "anos"}[d.group(3)]
            if d.group(2) == "1":
                unidade = "mês" if unidade == "meses" else "ano" if unidade == "anos" else unidade
            ficha["duracao"] = ("até " if (d.group(1) or "").strip() in ("ate", "no maximo", "maximo de") else "") \
                + d.group(2) + " " + unidade
    return ficha or None


IDIOMAS_TRABALHO = {"pt": r"portugues|portuguese", "en": r"ingles|english", "es": r"espanhol|spanish|espanol"}
CABECA_TEMAS = re.compile(
    r"(eixos?\s+tematicos?|grupos?\s+de\s+trabalho|\bgts\b|trilhas?\s+tematicas?|areas?\s+tematicas?|"
    r"linhas?\s+tematicas?|simposios?\s+tematicos?|topicos\s+de\s+interesse|topics\s+of\s+interest|"
    r"temas?\s+de\s+interesse|dossie\s+tematico)\s*:?", re.I)
CORTE_TEMAS = re.compile(r"inscric|prazo|\bdatas?\b|submiss|normas|envio|valores|taxa|programac|cronograma|contato", re.I)
PARADAS = set("""a o as os de da do das dos e em no na nos nas um uma uns umas para por com sem sobre entre ate
que se ao aos à às ou como mais menos seu sua seus suas este esta estes estas esse essa isso the and for with from
of to in on at by an be are is will this that edital chamada evento eventos trabalho trabalhos inscricao inscricoes
prazo prazos data datas pagina site acesso clique aqui sera serao deve devem pode podem sobre ano anos dia dias
mais todos todas cada outros outras pelo pela pelos pelas onde quando qual quais nao sim tambem apos antes ainda
universidade federal instituto programa nacional brasil brasileira brasileiro congresso edicao oficial areas
submissao revista artigo artigos publicacao numero volume profa professor professora autores autor""".split())


def leitura_do_edital(texto, classif=None):
    """Regras de submissão e temas do edital, para comparar com os estudos de
    cada pessoa. texto: página (e anexos) sem normalizar. None se nada achar."""
    if not texto:
        return None
    t = norm(texto)
    sub = (classif or carregar_classificacao()).get("submissao") or {}
    achou = lambda chave: bool(sub.get(chave) and sub[chave].search(t))
    modal = sorted(nome for nome, rx in (sub.get("modalidades") or {}).items() if rx.search(t))
    idiomas = []
    trechos = re.findall(r"(?:idioma|lingua|language|redigid|escrit|submetid|aceit|written)\w*.{0,120}", t)
    trechos += re.findall(r"\b(?:em|in)\s+(?:portugues|ingles|espanhol|english|portuguese|spanish)\w*"
                          r"(?:\s*(?:,|ou|e|or|and)\s*(?:portugues|ingles|espanhol|english|portuguese|spanish))*", t)
    for trecho in trechos:
        idiomas += [k for k, rx in IDIOMAS_TRABALHO.items() if re.search(rx, trecho) and k not in idiomas]
    temas = []
    # Mesma posição no texto original e no normalizado (um caractere por caractere).
    alinhado = "".join((norm(c) or c)[:1] for c in texto[:30000])
    m = CABECA_TEMAS.search(alinhado)
    inicio = m.end() if m else None
    if inicio is None and (g := re.search(r"\bgt\s*\d", alinhado)):
        inicio = g.start()
    if inicio is not None:
        trecho = texto[inicio:inicio + 700]
        for parte in re.split(r"\s*(?:;|•|·|\u2013|\s-\s|\b(?:gt|eixo|trilha)\s*\d+\s*[:.\-]?|\s\d{1,2}\s*[.)]\s)\s*", trecho, flags=re.I):
            parte = limpar(parte)
            fim = re.search(r"\.\s|:", parte)  # o tema acaba no ponto; depois vem outro assunto
            cabeca = (parte[:fim.start()] if fim else parte).strip(" .,:")
            corte = CORTE_TEMAS.search("".join((norm(c) or c)[:1] for c in cabeca))
            if corte:  # "Economia solidária Prazo de submissão": fica só o tema
                fim, cabeca = True, cabeca[:corte.start()].strip(" .,:-")
            if 4 <= len(cabeca) <= 90 and cabeca not in temas:
                temas.append(cabeca)
            if fim or len(temas) == 12:
                break
        if len(temas) < 2:
            temas = []
    contagem = {}
    for palavra in re.findall(r"[a-z]{5,}", t[:20000]):
        if palavra not in PARADAS:
            contagem[palavra] = contagem.get(palavra, 0) + 1
    palavras = [p for p, n in sorted(contagem.items(), key=lambda x: (-x[1], x[0])) if n >= 2][:25]
    leitura = {"inedito": achou("inedito") or None, "republica": achou("republicacao") or None,
               "idiomas": idiomas, "modalidades": modal, "temas": temas, "palavras": palavras}
    leitura = {k: v for k, v in leitura.items() if v}
    return leitura or None


def host(url):
    return urlparse(url or "").netloc.lower().removeprefix("www.")


def divulgado_por(link, fonte):
    """Nome da fonte quando ela só repassa a chamada de outro órgão (o link do
    item está em outro site). None quando a chamada é da própria fonte."""
    proprios = {host(fonte.get("url"))} | {host((fonte.get("reserva") or {}).get("url"))} \
        | {host(u) for u in fonte.get("dominios_proprios") or []}
    h = host(link)
    if not h or any(h == p or h.endswith("." + p) or p.endswith("." + h) for p in proprios if p):
        return None
    if h.endswith("gov.br") and any(p.endswith("gov.br") for p in proprios):
        return None  # gov.br: CNPq, CAPES e DOU ficam no mesmo portal
    return fonte.get("nome")


def link_direto(link, fonte):
    """O link leva à página ou ao PDF da chamada (não à listagem da fonte nem à página inicial)."""
    u = urlparse(link or "")
    if u.scheme not in ("http", "https") or not u.netloc:
        return False
    listagens = {(fonte.get("url") or "").rstrip("/"), ((fonte.get("reserva") or {}).get("url") or "").rstrip("/")}
    if fonte.get("formato") == "programa":
        return True  # página única do programa: a própria página é a chamada
    if link.rstrip("/") in listagens:
        return False
    return not (u.path in ("", "/") and host(link) == host(fonte.get("url")))


def carregar_classificacao():
    """config/classificacao.yaml: termos de "internacional" e palavras por idioma."""
    cfg = yaml.safe_load((RAIZ / "config" / "classificacao.yaml").read_text(encoding="utf-8"))
    partes = []
    for termo in cfg["internacional"]["termos"]:
        t = re.escape(norm(str(termo)))
        partes.append(t[:-2] + r"\w*" if t.endswith(r"\*") else t + r"\b")
    # Trechos que citam "internacional"/"exterior" sem tornar o item internacional
    # (ex.: "eventos de abrangência internacional ou nacional", menus do gov.br).
    ignorar = [r"\s+".join(re.escape(p) for p in norm(str(t)).split())
               for t in cfg["internacional"].get("ignorar") or []]
    idiomas = cfg.get("idiomas", {})
    marcadores = {nome: re.compile(r"\b(" + "|".join(_padrao(t) for t in termos) + ")")
                  for nome, termos in (cfg.get("marcadores") or {}).items() if termos}
    publico = {nome: re.compile(r"\b(" + "|".join(_padrao(t) for t in termos) + ")")
               for nome, termos in (cfg.get("publico") or {}).items() if termos}
    rx = lambda termos: re.compile(r"\b(" + "|".join(_padrao(t) for t in termos) + ")") if termos else None
    sub = cfg.get("submissao") or {}
    submissao = {"inedito": rx(sub.get("inedito")), "republicacao": rx(sub.get("republicacao")),
                 "modalidades": {k: rx(v) for k, v in (sub.get("modalidades") or {}).items() if v}}
    return {
        "marcadores": marcadores,
        "publico": publico,
        "submissao": submissao,
        "internacional": re.compile(r"\b(" + "|".join(partes) + ")"),
        "ignorar": re.compile("|".join(ignorar)) if ignorar else None,
        # str(): no YAML, palavras como no/on viram booleanos se não estiverem entre aspas
        "palavras": {k: {norm(str(p)) for p in v} for k, v in idiomas.get("palavras", {}).items()},
        "minimo": int(idiomas.get("minimo_palavras", 4)),
        "vantagem": float(idiomas.get("vantagem", 1.5)),
    }


def alcance_do_item(texto, fonte, classif):
    """Alcance da fonte; vira "internacional" se o texto (já normalizado) indicar."""
    base = fonte.get("alcance") if fonte.get("alcance") in ALCANCES else "nacional"
    if classif.get("ignorar"):
        texto = classif["ignorar"].sub(" ", texto)
    return "internacional" if classif["internacional"].search(texto) else base


def detectar_idioma(texto, padrao, classif):
    """Conta palavras comuns de cada idioma no texto normalizado. Sem maioria
    clara (ou com pouco texto), fica o idioma padrão da fonte."""
    padrao = padrao if padrao in IDIOMAS else "pt"
    palavras = re.findall(r"[a-z]+", texto)
    contagem = sorted(((sum(1 for p in palavras if p in conj), lang)
                       for lang, conj in classif["palavras"].items()), reverse=True)
    if not contagem or contagem[0][0] < classif["minimo"]:
        return padrao
    (n1, l1), n2 = contagem[0], (contagem[1][0] if len(contagem) > 1 else 0)
    return l1 if n1 >= classif["vantagem"] * max(n2, 1) else padrao


def agora_utc():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def chave_edital(fonte, titulo):
    """Mesmo edital: mesma fonte e mesmo título sem "- Retificação", "- Alteração" etc."""
    return (fonte, SUFIXO.sub("", norm(titulo)).strip())


def classificar_tipo(texto, padrao_fonte=None):
    for tipo, regex in TIPOS:
        if re.search(regex, texto):
            return tipo
    return padrao_fonte or "fomento"


def tipo_do_item(titulo_norm, fonte, padrao=None):
    """Aviso de revista (fonte com "issn") que passou pelo "exigir" é chamada para
    publicação, mesmo com "chamada de trabalhos" no título (que lembraria fomento)."""
    if fonte.get("issn"):
        return "publicacao"
    return classificar_tipo(titulo_norm, padrao or fonte.get("tipo_padrao"))


def areas_do_item(texto, areas, fonte):
    """Áreas pelas palavras-chave; sem nenhuma, a área padrão da fonte (ex.: ANPEC
    é sempre economia), e só então "geral"."""
    achadas = classificar_areas(texto, areas)
    if achadas == ["geral"] and fonte.get("area_padrao") in areas:
        return [fonte["area_padrao"]]
    return achadas


def juntar_termos(areas):
    """config/areas.yaml: "termos_extras" (levantamentos de palavras-chave) somam-se aos "termos"."""
    for a in areas.values():
        a["termos"] = list(a.get("termos") or []) + [t for t in a.get("termos_extras") or [] if t not in a.get("termos", [])]
    return areas


def areas_pelo_texto(texto, areas, minimo=2):
    """Áreas pelo texto longo da página ou do PDF: só conta a área com pelo menos
    "minimo" ocorrências de termos (uma menção solta no rodapé não basta)."""
    achadas = []
    for slug, a in areas.items():
        n = sum(len(re.findall(r"\b" + re.escape(norm(t)) + r"\b", texto)) for t in a["termos"])
        if n >= minimo:
            achadas.append(slug)
    return achadas if 0 < len(achadas) <= MAX_AREAS else ["geral"]


# Com 49 áreas, chamada que cita muitas delas ("todas as áreas: medicina, direito,
# engenharia…") é chamada aberta a todos, não de cada uma das citadas.
MAX_AREAS = 6


def classificar_areas(texto, areas):
    achadas = [slug for slug, a in areas.items()
               if any(re.search(r"\b" + re.escape(norm(t)) + r"\b", texto) for t in a["termos"])]
    if len(achadas) > MAX_AREAS:
        return ["geral"]
    return achadas or ["geral"]  # sem área específica = interessa a todos


# ------------------------------------------------------------------ banco

def abrir_db():
    DB.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS oportunidades (
        id TEXT PRIMARY KEY, fonte TEXT, titulo TEXT, link TEXT, contexto TEXT,
        tipo TEXT, areas TEXT, prazo TEXT, coletado_em TEXT)""")
    colunas = [c[1] for c in con.execute("PRAGMA table_info(oportunidades)")]
    # detalhe: versão da leitura da página do edital (ver enriquecer);
    # encerrado: 1 quando a página já traz resultado ou encerramento e não há prazo;
    # lido_em: data da última leitura da página.
    # uf, alcance, idioma: ver fontes.yaml e classificacao.yaml;
    # alterado_em: data e hora (UTC) em que o prazo mudou ou surgiu retificação;
    # marcadores: lista JSON (submissao, chamada-artigos, fomento-evento);
    # valor, objeto, elegibilidade: lidos na página ou no PDF do edital (enriquecer);
    # publico: lista JSON (ver PUBLICOS); divulgado_por: fonte que só repassa a chamada;
    # manual: 1 para itens de config/manuais.yaml (o robô não os relê nem reclassifica);
    # evento: JSON {"inicio", "fim", "local"} com a data do evento, quando houver;
    # tambem_em: JSON com as outras fontes que publicaram o mesmo link;
    # leitura: JSON com as regras de submissão e os temas do edital (leitura_do_edital).
    # ficha: JSON {"taxa", "isencao", "duracao"} lido no edital (ficha_do_texto);
    # prazos_anteriores: JSON [{"prazo", "ate"}], os prazos que o edital já teve
    # ("ate" é o dia em que o Radar viu a mudança).
    for nome, tipo in [("detalhe", "INTEGER"), ("encerrado", "INTEGER"), ("lido_em", "TEXT"),
                       ("uf", "TEXT"), ("alcance", "TEXT"), ("idioma", "TEXT"), ("alterado_em", "TEXT"),
                       ("marcadores", "TEXT"), ("valor", "TEXT"), ("publico", "TEXT"), ("objeto", "TEXT"),
                       ("elegibilidade", "TEXT"), ("divulgado_por", "TEXT"), ("manual", "INTEGER"),
                       ("evento", "TEXT"), ("tambem_em", "TEXT"), ("leitura", "TEXT"), ("ficha", "TEXT"),
                       ("prazos_anteriores", "TEXT")]:
        if nome not in colunas:
            con.execute(f"ALTER TABLE oportunidades ADD COLUMN {nome} {tipo}")
    con.execute("CREATE TABLE IF NOT EXISTS fontes (nome TEXT PRIMARY KEY, falhas INTEGER)")
    # Última leitura de cada fonte (para docs/fontes.json): data e hora (UTC),
    # itens analisados e mensagem curta de erro (vazia quando deu certo).
    colunas = [c[1] for c in con.execute("PRAGMA table_info(fontes)")]
    for nome, tipo in [("lida_em", "TEXT"), ("analisados", "INTEGER"), ("erro", "TEXT")]:
        if nome not in colunas:
            con.execute(f"ALTER TABLE fontes ADD COLUMN {nome} {tipo}")
    return con


def registrar(con, nome, deu_certo, analisados=0, erro=None):
    """Guarda a leitura da fonte e conta as falhas seguidas. Devolve o total atual."""
    atual = con.execute("SELECT falhas FROM fontes WHERE nome=?", (nome,)).fetchone()
    falhas = 0 if deu_certo else (atual["falhas"] if atual else 0) + 1
    con.execute("INSERT OR REPLACE INTO fontes (nome, falhas, lida_em, analisados, erro) VALUES (?, ?, ?, ?, ?)",
                (nome, falhas, agora_utc(), analisados, erro))
    return falhas


def com_prazo_anterior(anteriores, prazo, ate=None):
    """Acrescenta um prazo ao histórico ([{"prazo", "ate"}], os 5 últimos)."""
    if any(a["prazo"] == prazo for a in anteriores):
        return anteriores
    return (anteriores + [{"prazo": prazo, "ate": ate or HOJE.isoformat()}])[-5:]


def prorrogar(con, id_, novo, fonte):
    """A listagem da PRÓPRIA fonte do item mostra um prazo mais tarde que o gravado
    (quem só repassa pode trazer outra data, como um prazo interno): troca o prazo,
    guarda o anterior no histórico e marca como alterado. Devolve True se mudou."""
    l = con.execute("SELECT fonte, prazo, prazos_anteriores, manual FROM oportunidades WHERE id=?", (id_,)).fetchone()
    if not l or l["manual"] or l["fonte"] != fonte or not novo or not l["prazo"] or novo <= l["prazo"]:
        return False
    anteriores = com_prazo_anterior(json.loads(l["prazos_anteriores"] or "[]"), l["prazo"])
    con.execute("UPDATE oportunidades SET prazo=?, prazos_anteriores=?, alterado_em=? WHERE id=?",
                (novo, json.dumps(anteriores), agora_utc(), id_))
    return True


SEM_PAGINA_PROPRIA = {"sigaa"}  # formatos cujos itens não têm página de detalhe


def enriquecer(con, areas, cfg_fontes=(), limite=60):
    """Abre a página de cada edital para achar prazo, área e se já encerrou. Se a
    página não traz o prazo, lê os PDFs de edital e retificação anexos.
    Coluna detalhe: VERSAO_LEITURA = lida pela versão atual; valores menores
    (inclusive 0 a -4, falhas) são lidos de novo. Itens abertos sem prazo são
    relidos a cada RELER_APOS_DIAS dias."""
    reler = (HOJE - dt.timedelta(days=RELER_APOS_DIAS)).isoformat()
    perto = (HOJE + dt.timedelta(days=PERTO_DO_PRAZO)).isoformat()
    reler_perto = (HOJE - dt.timedelta(days=RELER_PERTO_APOS)).isoformat()
    plone, fontes = hosts_plone(cfg_fontes), {f["nome"]: f for f in cfg_fontes}
    classif = carregar_classificacao()
    linhas = con.execute(
        "SELECT * FROM oportunidades WHERE (encerrado IS NULL OR encerrado = 0) "
        "AND (manual IS NULL OR manual = 0) AND (prazo IS NULL OR prazo >= ?) "
        "AND (detalhe IS NULL OR detalhe BETWEEN -4 AND ? "
        "     OR (prazo IS NULL AND (lido_em IS NULL OR lido_em <= ?)) "
        "     OR (prazo <= ? AND (lido_em IS NULL OR lido_em <= ?))) "
        "ORDER BY detalhe IS NOT NULL, coletado_em DESC LIMIT ?",
        (HOJE.isoformat(), VERSAO_LEITURA - 1, reler, perto, reler_perto, limite)).fetchall()
    lidas, com_prazo, encerradas, fora = 0, 0, 0, {}  # fora: falhas seguidas por site
    for l in linhas:
        site = urlparse(l["link"]).netloc
        if fora.get(site, 0) >= 2:  # site recusando conexão: fica para a próxima
            continue
        if fontes.get(l["fonte"], {}).get("formato") in SEM_PAGINA_PROPRIA:
            # o "link" é a própria lista (com âncora): nada a abrir, a lista já deu o prazo
            con.execute("UPDATE oportunidades SET detalhe=?, lido_em=? WHERE id=?",
                        (VERSAO_LEITURA, HOJE.isoformat(), l["id"]))
            continue
        pagina = detalhar(l["link"], plone=site in plone)
        if pagina is None:
            fora[site] = fora.get(site, 0) + 1
            con.execute("UPDATE oportunidades SET detalhe=? WHERE id=?",
                        (min(l["detalhe"] or 0, 0) - 1, l["id"]))
            continue
        fora[site], lidas = 0, lidas + 1
        texto, anexos = l["contexto"] + ". " + pagina["texto"], None
        prazo = extrair_prazo(texto)
        if not prazo:
            anexos = ler_documentos(pagina["documentos"])
            prazo = extrair_prazo(texto + ". " + anexos)
        valor, objeto = valor_do_texto(texto), objeto_do_texto(texto)
        if (not valor or not objeto) and anexos is None and pagina["documentos"]:
            anexos = ler_documentos(pagina["documentos"])
        if anexos:
            valor, objeto = valor or valor_do_texto(anexos), objeto or objeto_do_texto(anexos)
        completo = norm(texto + ". " + (anexos or ""))
        releitura = l["detalhe"] == VERSAO_LEITURA and l["lido_em"]
        # Prazo já conhecido: a releitura só o troca por um prazo MAIS TARDE
        # (prorrogação). Sem prazo na página ou com data anterior, vale o que estava.
        if releitura and l["prazo"] and (not prazo or prazo < l["prazo"]):
            prazo = l["prazo"]
        encerrado = int(not prazo and any(DOC_ENCERRADO.search(norm(t))
                                          for t, _ in pagina["documentos"]))
        com_prazo, encerradas = com_prazo + bool(prazo), encerradas + encerrado
        resumo = norm(l["titulo"] + " " + l["contexto"] + " " + (objeto or "") + " " + pagina["texto"][:800])
        novas = classificar_areas(resumo, areas)
        if novas == ["geral"]:  # a releitura não rebaixa uma área já conhecida (ex.: area_padrao)
            novas = [a for a in json.loads(l["areas"]) if a != "geral"] or areas_pelo_texto(completo[:8000], areas)
        fonte = fontes.get(l["fonte"], {})
        alcance = alcance_do_item(norm(l["titulo"] + " " + l["contexto"] + " " + pagina["texto"][:1500]),
                                  fonte, classif)
        idioma = detectar_idioma(norm(l["titulo"] + " " + l["contexto"] + " " + pagina["texto"][:3000]),
                                 fonte.get("idioma"), classif)
        tipo = tipo_do_item(norm(l["titulo"]), fonte, l["tipo"])
        marcas = sorted(set(marcadores_do_item(norm(l["titulo"] + " " + l["contexto"] + " " + pagina["texto"][:4000]),
                                               tipo, classif)) | set(fonte.get("marcadores") or []))
        # Público pelo título, resumo e objeto; o texto inteiro cita "pesquisador"
        # (orientador) até em edital de iniciação científica.
        publico = publico_do_item(norm(l["titulo"] + " " + l["contexto"] + " " + (objeto or "")), tipo, classif, fonte) \
            or publico_do_item(norm(pagina["texto"][:1500]), tipo, classif, fonte)
        elegivel = elegibilidade_do_texto(completo[:30000])
        leitura = leitura_do_edital(pagina["texto"] + ". " + (anexos or ""), classif) \
            if tipo in ("evento", "publicacao", "competicao") or set(marcas) & {"submissao", "chamada-artigos"} else None
        # "Mudou": o prazo mudou numa releitura da MESMA versão do leitor (uma
        # versão nova do leitor relê tudo e não deve marcar mudança para todos).
        mudou = releitura and prazo and prazo != l["prazo"]
        ficha = ficha_do_texto(completo[:60000], tipo)
        anteriores = json.loads(l["prazos_anteriores"] or "[]")
        if mudou and l["prazo"]:
            anteriores = com_prazo_anterior(anteriores, l["prazo"])
        anteriores = [a for a in anteriores if prazo and a["prazo"] < prazo]  # só datas antes do prazo atual
        con.execute(
            "UPDATE oportunidades SET prazo=?, areas=?, tipo=?, detalhe=?, encerrado=?, "
            "lido_em=?, alcance=?, idioma=?, alterado_em=?, marcadores=?, valor=?, objeto=?, "
            "elegibilidade=?, publico=?, leitura=?, ficha=?, prazos_anteriores=? WHERE id=?",
            (prazo, json.dumps(novas), tipo, VERSAO_LEITURA, encerrado,
             HOJE.isoformat(), alcance, idioma, agora_utc() if mudou else l["alterado_em"],
             json.dumps(marcas), valor, objeto, elegivel, json.dumps(publico),
             json.dumps(leitura, ensure_ascii=False) if leitura else None,
             json.dumps(ficha, ensure_ascii=False) if ficha else None,
             json.dumps(anteriores) if anteriores else None, l["id"]))
        con.commit()  # uma página por vez: uma interrupção não perde o que já foi lido
        time.sleep(0.5)
    con.commit()  # as marcas de falha (detalhe negativo) também
    print(f"detalhes: {lidas} páginas lidas de {len(linhas)} pendentes "
          f"({com_prazo} com prazo, {encerradas} já encerradas)")


def marcar_retificacao(con, novo):
    """Um item novo com o mesmo título de outro da mesma fonte (ex.: "Edital X -
    Retificação") marca todo o grupo como alterado agora."""
    if not SUFIXO.search(norm(novo["titulo"])):
        return  # título igual sem "- Retificação" é outro edital, não mudança
    chave = chave_edital(novo["fonte"], novo["titulo"])
    irmaos = [l["id"] for l in con.execute("SELECT id, titulo FROM oportunidades WHERE fonte=?", (novo["fonte"],))
              if chave_edital(novo["fonte"], l["titulo"]) == chave]
    if len(irmaos) > 1:
        quando = agora_utc()
        con.executemany("UPDATE oportunidades SET alterado_em=? WHERE id=?", [(quando, i) for i in irmaos])


def areas_somadas(atuais, texto, areas):
    """Áreas novas de config/areas.yaml em itens já gravados: soma as achadas pelo
    título e resumo às que o item tem (da fonte ou da página lida), sem tirar nada.
    Um item "geral" passa a específico só se o texto apontar até MAX_AREAS áreas."""
    novas = [a for a in classificar_areas(texto, areas) if a != "geral"]
    if not novas:
        return atuais
    if atuais == ["geral"]:
        return novas
    soma = list(dict.fromkeys(atuais + novas))
    return soma if len(soma) <= MAX_AREAS else atuais


def atualizar_metadados(con, cfg_fontes, areas=None):
    """Preenche uf, alcance e idioma de itens antigos (migração) e segue as
    mudanças de uf/alcance em fontes.yaml. Um item já marcado como internacional
    (inclusive pela página lida) continua internacional. Também acerta o tipo dos
    avisos de revistas e encerra itens que um "ignorar" novo da fonte descarta.
    Com "areas", soma as áreas novas que o título e o resumo indicarem."""
    classif, fontes = carregar_classificacao(), {f["nome"]: f for f in cfg_fontes}
    mudancas = []
    linhas = con.execute("SELECT id, fonte, titulo, link, contexto, tipo, uf, alcance, idioma, marcadores, "
                         "encerrado, divulgado_por, areas FROM oportunidades WHERE manual IS NULL OR manual = 0").fetchall()
    for l in linhas:
        fonte = fontes.get(l["fonte"], {})
        tipo = "publicacao" if fonte.get("issn") else l["tipo"]
        ignorar = fonte.get("ignorar")
        descartar = DESCARTE.search(norm(l["titulo"])) or (ignorar and re.search(ignorar, norm(l["titulo"])))
        encerrado = 1 if descartar else l["encerrado"]
        texto = norm(l["titulo"] + " " + (l["contexto"] or ""))
        uf = fonte.get("uf") or None
        alcance = "internacional" if l["alcance"] == "internacional" else alcance_do_item(texto, fonte, classif)
        idioma = l["idioma"] or detectar_idioma(texto, fonte.get("idioma"), classif)
        # Marcadores pelo título e resumo; os achados na página (enriquecer) ficam.
        marcas = json.dumps(sorted(set(json.loads(l["marcadores"] or "[]"))
                                   | set(marcadores_do_item(texto, tipo, classif)) | set(fonte.get("marcadores") or [])))
        repasse = divulgado_por(l["link"], fonte) if fonte else l["divulgado_por"]
        atuais = json.loads(l["areas"] or '["geral"]')
        areas_item = json.dumps(areas_somadas(atuais, texto, areas)) if areas else l["areas"]
        novo = (uf, alcance, idioma, marcas, tipo, encerrado, repasse, areas_item)
        if novo != (l["uf"], l["alcance"], l["idioma"], l["marcadores"], l["tipo"], l["encerrado"], l["divulgado_por"],
                    l["areas"]):
            mudancas.append((*novo, l["id"]))
    con.executemany("UPDATE oportunidades SET uf=?, alcance=?, idioma=?, marcadores=?, tipo=?, encerrado=?, "
                    "divulgado_por=?, areas=? WHERE id=?", mudancas)
    con.commit()
    return len(mudancas)


# ------------------------------------------------- itens cadastrados à mão
MANUAIS = RAIZ / "config" / "manuais.yaml"
TIPOS_VALIDOS = {"fomento", "bolsa", "pos-graduacao", "evento", "concurso-vaga", "estagio", "emprego",
                 "competicao", "publicacao"}


def carregar_manuais(caminho=None):
    """config/manuais.yaml: oportunidades cadastradas à mão (ver o cabeçalho do
    arquivo). Campo obrigatório ausente ou inválido interrompe com mensagem clara."""
    caminho = caminho or MANUAIS
    if not caminho.exists():
        return []
    itens = (yaml.safe_load(caminho.read_text(encoding="utf-8")) or {}).get("itens") or []
    for n, i in enumerate(itens, 1):
        quem = f"{caminho.name}, item {n} ({(i.get('titulo') or '?')[:40]})"
        for campo in ("titulo", "fonte", "link", "tipo", "areas"):
            if not i.get(campo):
                raise SystemExit(f"{quem}: falta o campo '{campo}'")
        if not re.match(r"https?://", i["link"]):
            raise SystemExit(f"{quem}: link precisa começar com http:// ou https://")
        if i["tipo"] not in TIPOS_VALIDOS:
            raise SystemExit(f"{quem}: tipo '{i['tipo']}' desconhecido ({', '.join(sorted(TIPOS_VALIDOS))})")
        for campo in ("prazo", "desde"):
            if i.get(campo):
                i[campo] = str(i[campo])
                dt.date.fromisoformat(i[campo])  # AAAA-MM-DD; erro claro do Python se não for
        ev = i.get("evento") or {}
        for campo in ("inicio", "fim"):
            if ev.get(campo):
                ev[campo] = str(ev[campo])
                dt.date.fromisoformat(ev[campo])
        ruins = [p for p in i.get("publico") or [] if p not in PUBLICOS]
        if ruins:
            raise SystemExit(f"{quem}: público desconhecido {ruins} (use {', '.join(PUBLICOS)})")
    return itens


def link_normalizado(link):
    """Para comparar links: sem http/https, sem www. e sem barra final. A âncora
    (#) fica: os coletores já a tiram dos links de página, e no SIGAA ela é o que
    distingue um edital do outro na mesma lista."""
    u = urlparse(link or "")
    return (host(link) + u.path.rstrip("/") + (("?" + u.query) if u.query else "")
            + (("#" + u.fragment) if u.fragment else ""))


def aplicar_manuais(con, manuais):
    """Grava (ou atualiza) os itens manuais no banco. O id é o mesmo de um item
    coletado com o mesmo link, então nunca há duas linhas para a mesma página.
    A data de entrada ("desde" ou a primeira gravação) é mantida."""
    for i in manuais:
        id_ = hashlib.sha1(i["link"].encode()).hexdigest()[:16]
        antes = con.execute("SELECT coletado_em FROM oportunidades WHERE id=?", (id_,)).fetchone()
        reg = {
            "id": id_, "fonte": i["fonte"], "titulo": i["titulo"], "link": i["link"],
            "contexto": i.get("objeto") or i["titulo"], "tipo": i["tipo"], "areas": json.dumps(i["areas"]),
            "prazo": i.get("prazo"), "coletado_em": (antes["coletado_em"] if antes else None) or i.get("desde") or HOJE.isoformat(),
            "uf": i.get("uf") or None, "alcance": i.get("alcance") or "nacional", "idioma": i.get("idioma") or "pt",
            "marcadores": json.dumps(sorted(i.get("marcadores") or [])), "valor": i.get("valor"),
            "publico": json.dumps(i.get("publico") or []), "objeto": i.get("objeto"),
            "elegibilidade": i.get("elegibilidade"), "divulgado_por": i.get("divulgado_por"),
            "evento": json.dumps(i["evento"], ensure_ascii=False, default=str) if i.get("evento") else None,
            "detalhe": VERSAO_LEITURA, "lido_em": HOJE.isoformat(),
        }
        colunas = list(reg)
        con.execute(
            f"INSERT INTO oportunidades ({', '.join(colunas)}, encerrado, manual) VALUES "
            f"({', '.join(':' + c for c in colunas)}, 0, 1) ON CONFLICT(id) DO UPDATE SET "
            + ", ".join(f"{c}=excluded.{c}" for c in colunas if c != "id") + ", encerrado=0, manual=1", reg)
    con.commit()
    return len(manuais)


def ja_manual(item, fonte, manuais):
    """O item coletado é o mesmo de um manual: mesmo link (sem http/https, www. e
    barra final) ou, na mesma fonte, título que bate com o "casar" do manual."""
    for m in manuais:
        if link_normalizado(m["link"]) == link_normalizado(item["link"]):
            return m
        if m.get("casar") and m["fonte"] == fonte["nome"] and re.search(m["casar"], norm(item["titulo"])):
            return m
    return None


def coletar_sigaa(fonte):
    """Lista pública de processos seletivos do SIGAA em tabela (ex.: UFPE). Cada
    edital é uma linha "agrupador" seguida das linhas de curso, nível, vagas e
    período de inscrições; as colunas variam entre universidades (UFS tem
    "Nível", UFPE não) e são achadas pelo cabeçalho. O detalhe abre por
    formulário (JSF), sem endereço próprio: o link é a própria lista, com uma
    âncora pelo título."""
    sopa = BeautifulSoup(baixar(fonte["url"]), "html.parser")
    tabela = sopa.select_one("table.listagem")
    if tabela is None:
        return []
    cabecalho = [norm(th.get_text(" ")) for th in tabela.select("thead th")]
    coluna = lambda nome: next((n for n, c in enumerate(cabecalho) if c.startswith(nome)), None)
    c_curso, c_nivel, c_periodo = coluna("curso"), coluna("nivel"), coluna("periodo")
    if c_curso is None or c_periodo is None:
        raise ValueError("tabela do SIGAA sem as colunas Curso e Período")
    itens, atual = [], None
    for tr in tabela.select("tr"):
        agrupador = tr.select_one("td.agrupador")
        if agrupador is not None:
            titulo = limpar(agrupador.get_text(" ")).lstrip("\u203a ").strip()
            if titulo:  # na UFPE o mesmo edital se repete, um bloco por nível
                atual = next((i for i in itens if i["titulo"] == titulo), None)
                if atual is None:
                    atual = {"titulo": titulo, "cursos": [], "periodos": []}
                    itens.append(atual)
            continue
        celulas = [limpar(td.get_text(" ")) for td in tr.find_all("td")]
        if atual is None or len(celulas) <= max(c_curso, c_periodo):
            continue
        curso, nivel = celulas[c_curso], celulas[c_nivel] if c_nivel is not None else ""
        curso = f"{curso} ({nivel.lower()})" if nivel else curso
        if curso and curso not in atual["cursos"]:
            atual["cursos"].append(curso)
        if celulas[c_periodo] and celulas[c_periodo] not in atual["periodos"]:
            atual["periodos"].append(celulas[c_periodo])
    saida = []
    for i in itens:
        cursos = ", ".join(i["cursos"][:3]) + (" e outros" if len(i["cursos"]) > 3 else "")
        titulo = f"{i['titulo']} \u2013 {cursos}" if cursos else i["titulo"]
        ancora = re.sub(r"[^a-z0-9]+", "-", norm(i["titulo"])).strip("-")[:80]
        contexto = f"{titulo}. Período de inscrições: {'; '.join(i['periodos'])}." if i["periodos"] else titulo
        saida.append({"titulo": titulo, "link": f"{fonte.get('pagina') or fonte['url']}#{ancora}",
                      "contexto": contexto[:600]})
    return [i for i in saida if len(i["titulo"]) >= 10]


def hosts_plone(cfg_fontes):
    return {urlparse(f["url"]).netloc for f in cfg_fontes if f.get("formato") == "plone"}


COLETORES = {"rss": coletar_rss, "plone": coletar_plone, "wordpress": coletar_wordpress,
             "pagina-evento": coletar_pagina_evento, "blocos": coletar_blocos, "nuxt": coletar_nuxt,
             "programa": coletar_programa, "sigaa": coletar_sigaa}


def ler_fonte(fonte):
    """Itens da fonte. Se o endereço principal falhar ou vier vazio e a fonte
    tiver "reserva" (outro endereço/formato), tenta a reserva. Devolve os itens
    e a configuração usada (a da reserva, se foi ela)."""
    tentativas = [fonte] + ([{**fonte, **fonte["reserva"], "reserva": None}] if fonte.get("reserva") else [])
    erro = None
    for cfg in tentativas:
        try:
            itens = COLETORES.get(cfg.get("formato"), coletar_html)(cfg)
            if itens or cfg.get("formato") == "programa":  # programa fechado: lista vazia é normal
                if cfg is not fonte:
                    print(f"     {fonte['nome']}: principal falhou ({erro}); usada a reserva")
                return itens, cfg
            erro = RuntimeError("nenhum item encontrado (o layout pode ter mudado)")
        except Exception as e:
            erro = e
    raise erro


def erro_curto(erro):
    """Mensagem curta para o relatório das fontes (HTTP 403, certificado, tempo esgotado...)."""
    if isinstance(erro, BloqueadoPorRobots):
        return "bloqueado pelo robots.txt"
    if isinstance(erro, requests.HTTPError) and erro.response is not None:
        return f"HTTP {erro.response.status_code}"
    if isinstance(erro, requests.exceptions.SSLError):
        return "erro de certificado"
    if isinstance(erro, requests.Timeout):
        return "tempo esgotado"
    if isinstance(erro, requests.ConnectionError):
        return "sem conexão"
    return limpar(str(erro))[:80] or type(erro).__name__


def coletar(cfg_fontes, areas):
    """Lê as fontes ativas. Devolve os itens novos, as fontes com 3 falhas
    seguidas e, por fonte, o resultado da leitura ({"analisados", "erro"})."""
    con, novos, falhas, persistentes, leitura = abrir_db(), [], [], [], {}
    classif = carregar_classificacao()
    manuais = carregar_manuais()
    aplicar_manuais(con, manuais)
    for fonte in cfg_fontes:
        if not fonte.get("ativa", True):
            continue
        nome = fonte["nome"]
        try:
            itens, fonte = ler_fonte(fonte)
        except Exception as erro:  # uma fonte fora do ar não derruba as outras
            seguidas = registrar(con, nome, False, 0, erro_curto(erro))
            falhas.append(f"{nome} ({seguidas}ª falha seguida): {erro}")
            leitura[nome] = {"analisados": 0, "erro": erro_curto(erro)}
            if seguidas >= 3:
                persistentes.append(nome)
            continue
        leitura[nome] = {"analisados": len(itens[:fonte.get("max_itens") or None]), "erro": None}
        registrar(con, nome, True, leitura[nome]["analisados"])
        ignorar = fonte.get("ignorar")  # regex de títulos a descartar (sem acento)
        exigir = fonte.get("exigir")    # regex que o título precisa ter (feeds com notícias)
        corte = (HOJE - dt.timedelta(days=fonte.get("dias_max", 180))).isoformat()
        for item in itens[:fonte.get("max_itens") or None]:
            if fonte.get("limpar_titulo"):
                item["titulo"] = limpar(re.sub(fonte["limpar_titulo"], "", item["titulo"]))
            if not re.match(r"https?://", item["link"] or ""):
                continue  # só http/https (nada de javascript:, data: etc.)
            if DESCARTE.search(norm(item["titulo"])) or (ignorar and re.search(ignorar, norm(item["titulo"]))):
                continue
            if exigir and not re.search(exigir, norm(item["titulo"])):
                continue
            if item.get("publicado") and item["publicado"] < corte:
                continue  # publicado há mais de "dias_max" dias
            igual = ja_manual(item, fonte, manuais)
            if igual:  # já cadastrado à mão: não duplica; avisa se o prazo lido for outro
                lido = extrair_prazo(item["contexto"])
                aviso = f" (prazo lido no site {lido}, no manuais.yaml {igual.get('prazo')})" \
                    if lido and lido != igual.get("prazo") else ""
                print(f"     {fonte['nome']}: \"{item['titulo'][:60]}\" já está em manuais.yaml{aviso}")
                continue
            texto = norm(item["titulo"] + " " + item["contexto"])
            if fonte.get("so_areas") and classificar_areas(norm(item["titulo"]), areas) == ["geral"]:
                continue  # fonte muito ampla (ex.: FAPESP): só o que tem uma área cadastrada no título
            reg = {
                "id": hashlib.sha1(item["link"].encode()).hexdigest()[:16],
                "fonte": fonte["nome"], "titulo": item["titulo"], "link": item["link"],
                "contexto": item["contexto"],
                "tipo": tipo_do_item(norm(item["titulo"]), fonte),
                "areas": json.dumps(areas_do_item(texto, areas, fonte)),
                "prazo": extrair_prazo(item["contexto"]),
                "coletado_em": HOJE.isoformat(),
                "uf": fonte.get("uf") or None,
                "alcance": alcance_do_item(texto, fonte, classif),
                "idioma": detectar_idioma(texto, fonte.get("idioma"), classif),
                "divulgado_por": divulgado_por(item["link"], fonte),
                "marcadores": json.dumps(sorted(fonte.get("marcadores") or [])),
            }
            if antigo(reg["titulo"], reg["prazo"], reg["link"]):
                continue
            cur = con.execute(
                "INSERT OR IGNORE INTO oportunidades "
                "(id,fonte,titulo,link,contexto,tipo,areas,prazo,coletado_em,uf,alcance,idioma,divulgado_por,"
                "marcadores) VALUES "
                "(:id,:fonte,:titulo,:link,:contexto,:tipo,:areas,:prazo,:coletado_em,:uf,:alcance,:idioma,"
                ":divulgado_por,:marcadores)",
                reg)
            if cur.rowcount:
                novos.append(reg)
                marcar_retificacao(con, reg)
            else:
                anotar_outra_fonte(con, reg["id"], fonte["nome"])
                if prorrogar(con, reg["id"], reg["prazo"], fonte["nome"]):
                    print(f"     {fonte['nome']}: prazo de \"{reg['titulo'][:60]}\" passou para {reg['prazo']}")
        print(f"ok   {fonte['nome']}: {len(itens)} itens")
    con.commit()
    enriquecer(con, areas, cfg_fontes)
    for f in falhas:
        print(f"FALHA {f}", file=sys.stderr)
    SAIDA.mkdir(exist_ok=True)
    (SAIDA / "falhas.txt").write_text("\n".join(falhas), encoding="utf-8")
    print(f"{len(novos)} oportunidades novas, {len(falhas)} fontes com falha "
          f"({len(persistentes)} há 3 execuções ou mais)")
    return novos, persistentes, leitura


def anotar_outra_fonte(con, id_, nome):
    """O link já está no banco por outra fonte (ex.: chamada do CNPq repassada pela
    Unicamp): guarda o nome desta em "tambem_em", para o site listar as duas."""
    l = con.execute("SELECT fonte, tambem_em FROM oportunidades WHERE id=?", (id_,)).fetchone()
    if not l or l["fonte"] == nome:
        return
    outras = json.loads(l["tambem_em"] or "[]")
    if nome not in outras:
        con.execute("UPDATE oportunidades SET tambem_em=? WHERE id=?", (json.dumps(outras + [nome]), id_))


def link_sem_copia(link):
    """Link normalizado sem o sufixo que o WordPress dá a um post repetido
    (".../escola-de-verao/" e ".../escola-de-verao-2/" são o mesmo aviso)."""
    return re.sub(r"(?<=[a-z])-[2-9]$", "", link_normalizado(link))


def chave_do_grupo(grupos, l):
    """Grupo do edital em abertas(): a retificação ("... - Alteração") entra no grupo
    do edital de mesmo título; um título igual SEM sufixo e com outro link é outro
    edital (ex.: duas "Bolsa de PD em Biologia Molecular" da FAPESP)."""
    base = chave_edital(l["fonte"], l["titulo"])
    irmaos = [k for k in grupos if k[:2] == base]
    if SUFIXO.search(norm(l["titulo"])):
        return irmaos[0] if irmaos else base
    link = link_sem_copia(l["link"])
    for k in irmaos:
        if all(SUFIXO.search(norm(x["titulo"])) or link_sem_copia(x["link"]) == link for x in grupos[k]):
            return k
    return base + (len(irmaos),) if irmaos else base


def abertas(con):
    """Tudo que não tem prazo conhecido ou cujo prazo ainda não venceu, menos o
    que a página do edital já mostra como encerrado."""
    linhas = con.execute(
        "SELECT * FROM oportunidades WHERE (prazo IS NULL OR prazo >= ?) "
        "AND (encerrado IS NULL OR encerrado = 0) "
        "ORDER BY prazo IS NULL, prazo, coletado_em DESC", (HOJE.isoformat(),))
    unicos, alterado, grupo = {}, {}, {}  # retificações ("... - Alteração") contam como o mesmo edital
    for l in linhas:
        if antigo(l["titulo"], l["prazo"], l["link"]):
            continue
        chave = chave_do_grupo(grupo, l)
        grupo.setdefault(chave, []).append(l)
        if chave not in unicos or len(l["titulo"]) < len(unicos[chave]["titulo"]):
            unicos[chave] = l
        if l["alterado_em"] and l["alterado_em"] > (alterado.get(chave) or ""):
            alterado[chave] = l["alterado_em"]

    def prazos(k, l):
        """Prazo do grupo: o mais tarde (a retificação prorroga); os outros vão ao histórico."""
        anteriores = json.loads(l["prazos_anteriores"]) if l["prazos_anteriores"] else []
        datas = sorted({g["prazo"] for g in grupo[k] if g["prazo"]})
        if len(datas) < 2:
            return l["prazo"], anteriores or None
        quando = (alterado.get(k) or HOJE.isoformat())[:10]
        for d in datas[:-1]:
            anteriores = com_prazo_anterior(anteriores, d, quando)
        return datas[-1], sorted(anteriores, key=lambda a: a["prazo"])
    return juntar_fontes([dict(l, areas=json.loads(l["areas"]), alterado_em=alterado.get(k),
                               prazo=prazos(k, l)[0], prazos_anteriores=prazos(k, l)[1],
                               marcadores=json.loads(l["marcadores"] or "[]"),
                               publico=json.loads(l["publico"]) if l["publico"] else None,
                               evento=json.loads(l["evento"]) if l["evento"] else None, divulgadores=None,
                               leitura=json.loads(l["leitura"]) if l["leitura"] else None,
                               ficha=json.loads(l["ficha"]) if l["ficha"] else None,
                               tambem_em=json.loads(l["tambem_em"] or "[]"))
                          for k, l in unicos.items()])


# Órgãos cujo número de chamada identifica o edital ("Chamada CNPq nº 33/2026").
ORGAOS = re.compile(r"\b(cnpq|capes|finep|fapesp|fapemig|faperj|fapesb|facepe|fapeal|fapitec|fapesq|funcap|"
                    r"fapern|fapepi|fapema|confap|embrapii|sebrae|mcti|ipea|daad|fulbright|gcub|serrapilheira)\b")
NUMERO_CHAMADA = re.compile(r"(?<![/\d])(\d{1,3})\s*/\s*(20\d{2})\b")


def chaves_do_edital(item):
    """Como reconhecer o mesmo edital vindo de fontes diferentes: o link (sem
    http/https, www. e barra final) e, se o título tiver órgão e número
    ("CNPq ... 33/2026"), o par órgão + número."""
    chaves = {("link", link_normalizado(item["link"]))}
    titulo = norm(item["titulo"])
    numero = NUMERO_CHAMADA.search(titulo)
    if numero:
        for orgao in ORGAOS.findall(titulo):
            chaves.add(("numero", orgao, int(numero.group(1)), numero.group(2)))
    return chaves


# Mesmo edital com títulos diferentes em duas fontes (ex.: a FAPESP e a ANPAD
# divulgando a mesma bolsa de pós-doutorado da FGV): regra conservadora, ou seja,
# fontes diferentes, o mesmo prazo e títulos com muitas palavras em comum.
VAZIAS_TITULO = set("""a o as os um uma de da do das dos e em no na nos nas para por com sem sobre ao aos
    edital editais chamada chamadas publica publico n no nº selecao processo seletivo abre abertas abertura
    inscricoes inscricao programa 2025 2026 2027 2028""".split())
MIN_PALAVRAS_COMUNS, MIN_SEMELHANCA = 4, 0.45


def palavras_do_titulo(titulo):
    return {p for p in re.findall(r"[a-z0-9]{3,}", norm(titulo)) if p not in VAZIAS_TITULO}


def titulos_parecidos(a, b):
    """True para o mesmo edital em fontes diferentes, pelo título e pelo prazo."""
    if a["fonte"] == b["fonte"] or not a["prazo"] or a["prazo"] != b["prazo"]:
        return False
    pa, pb = palavras_do_titulo(a["titulo"]), palavras_do_titulo(b["titulo"])
    comuns = len(pa & pb)
    return comuns >= MIN_PALAVRAS_COMUNS and comuns / len(pa | pb) >= MIN_SEMELHANCA


def juntar_fontes(itens):
    """O mesmo edital publicado por duas fontes (ex.: chamada do CNPq repassada
    pela Unicamp) vira um item só. Fica o da fonte de origem (sem
    "divulgado_por"), ou, entre repasses, o primeiro; "divulgadores" lista todas
    as fontes, a que ficou primeiro. Sem prazo no que ficou, vale o do outro."""
    grupos, dono = [], {}  # dono: chave -> índice do grupo
    for item in itens:
        chaves = chaves_do_edital(item)
        achados = sorted({dono[c] for c in chaves if c in dono})
        if not achados:
            grupos.append([item])
            n = len(grupos) - 1
        else:
            n = achados[0]
            grupos[n].append(item)
            for outro in achados[1:]:  # o item liga dois grupos: viram um só
                grupos[n] += grupos[outro]
                grupos[outro] = []
                dono.update({c: n for c, g in dono.items() if g == outro})
        for c in chaves:
            dono[c] = n
    # Segunda passada: grupos com títulos parecidos e o mesmo prazo viram um só.
    grupos = [g for g in grupos if g]
    for i in range(len(grupos)):
        for j in range(i + 1, len(grupos)):
            if grupos[i] and grupos[j] and any(titulos_parecidos(a, b) for a in grupos[i] for b in grupos[j]):
                print(f"     mesmo edital, títulos parecidos: \"{grupos[i][0]['titulo'][:60]}\" ({grupos[i][0]['fonte']}) "
                      f"= \"{grupos[j][0]['titulo'][:60]}\" ({grupos[j][0]['fonte']})")
                grupos[i] += grupos[j]
                grupos[j] = []
    saida = []
    for grupo in (g for g in grupos if g):
        fica = min(grupo, key=lambda i: (bool(i["divulgado_por"]), i.get("manual") != 1, not i["prazo"]))
        nomes = [fica["fonte"]] + [i["fonte"] for i in grupo if i is not fica] \
            + [n for i in grupo for n in i.get("tambem_em") or []]
        fica = dict(fica, divulgadores=list(dict.fromkeys(nomes)) if len(set(nomes)) > 1 else None)
        if not fica["prazo"]:
            fica["prazo"] = next((i["prazo"] for i in grupo if i["prazo"]), None)
        saida.append(fica)
    return saida


# ----------------------------------------------------------------- saídas

def br(iso):
    return dt.date.fromisoformat(iso).strftime("%d/%m/%Y") if iso else "prazo não identificado"


def gerar_newsletter(itens, areas, perfil, escolhidas, dias_novo=7, dias_prazo=21):
    quer = set(escolhidas) | {"geral"}
    meus = [i for i in itens if quer & set(i["areas"])]
    corte = (HOJE - dt.timedelta(days=dias_novo)).isoformat()
    limite = (HOJE + dt.timedelta(days=dias_prazo)).isoformat()
    novos = [i for i in meus if i["coletado_em"] >= corte]
    urgentes = [i for i in meus if i["prazo"] and i["prazo"] <= limite]
    nomes = ", ".join(areas[a]["nome"] for a in escolhidas if a in areas)

    def linha(i):
        return f"- **{i['titulo']}** ({i['fonte']}, {br(i['prazo'])})  \n  {i['link']}"

    partes = [f"# Radar de Oportunidades, edição de {HOJE.strftime('%d/%m/%Y')}", "",
              f"Áreas desta edição: {nomes}.", "",
              "> Rascunho gerado automaticamente. Os prazos são estimados a partir da",
              "> página de origem e devem ser conferidos no edital antes de publicar.", "",
              f"## Prazos que vencem em até {dias_prazo} dias", ""]
    partes += [linha(i) for i in urgentes] or ["Nenhum prazo próximo identificado."]
    for tipo, titulo in [("fomento", "Fomento e editais"), ("bolsa", "Bolsas"),
                         ("pos-graduacao", "Mestrado e doutorado"),
                         ("evento", "Congressos e eventos"),
                         ("concurso-vaga", "Concursos e seleções"),
                         ("estagio", "Estágios"),
                         ("emprego", "Empregos"),
                         ("competicao", "Competições e prêmios"),
                         ("publicacao", "Chamadas para publicação")]:
        grupo = [i for i in novos if TIPOS_EM_BREVE.get(i["tipo"], i["tipo"]) == tipo]
        if grupo:
            partes += ["", f"## {titulo} (novidades)", ""] + [linha(i) for i in grupo]
    # Assinatura no fim, como orienta a Ascom/Ufal (brasão no rodapé da newsletter).
    partes += ["", "---", "", "Radar de Oportunidades · projeto de extensão da Universidade Federal de Alagoas "
               "(Unidade Educacional Penedo)", "", f"![Universidade Federal de Alagoas]({SITE}marca/ufal-extenso-cor.png)"]
    SAIDA.mkdir(exist_ok=True)
    destino = SAIDA / f"newsletter-{perfil}.md"
    destino.write_text("\n".join(partes) + "\n", encoding="utf-8")
    print(f"newsletter: {destino} ({len(novos)} novidades, {len(urgentes)} prazos próximos)")


def vevento_do_evento(i):
    """Linhas de um VEVENT para os dias do próprio evento (campo "evento" com
    "inicio" e "fim"), além do prazo. Lista vazia se o item não tiver datas."""
    ev = i.get("evento") or {}
    if not ev.get("inicio"):
        return []
    inicio = dt.date.fromisoformat(ev["inicio"])
    fim = dt.date.fromisoformat(ev.get("fim") or ev["inicio"]) + dt.timedelta(days=1)
    titulo = i["titulo"].replace("\\", "").replace(",", "\\,").replace(";", "\\;")[:180]
    local = (ev.get("local") or "").replace("\\", "").replace(",", "\\,").replace(";", "\\;")
    return ["BEGIN:VEVENT", f"UID:{i['id']}-evento@radar-oportunidades", f"DTSTAMP:{HOJE.strftime('%Y%m%d')}T000000Z",
            f"DTSTART;VALUE=DATE:{inicio.strftime('%Y%m%d')}", f"DTEND;VALUE=DATE:{fim.strftime('%Y%m%d')}",
            f"SUMMARY:{titulo}"] + ([f"LOCATION:{local}"] if local else []) + [f"URL:{i['link']}", "END:VEVENT"]


def gerar_ics(itens):
    linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Radar de Oportunidades//PT-BR",
              "X-WR-CALNAME:Radar de Oportunidades (prazos)"]
    for i in itens:
        if not i["prazo"]:
            continue
        dia = i["prazo"].replace("-", "")
        fim = (dt.date.fromisoformat(i["prazo"]) + dt.timedelta(days=1)).strftime("%Y%m%d")
        titulo = i["titulo"].replace("\\", "").replace(",", "\\,").replace(";", "\\;")[:180]
        linhas += ["BEGIN:VEVENT", f"UID:{i['id']}@radar-oportunidades",
                   f"DTSTAMP:{HOJE.strftime('%Y%m%d')}T000000Z",
                   f"DTSTART;VALUE=DATE:{dia}", f"DTEND;VALUE=DATE:{fim}",
                   f"SUMMARY:Prazo: {titulo}", f"URL:{i['link']}", "END:VEVENT"]
        linhas += vevento_do_evento(i)
    linhas.append("END:VCALENDAR")
    (DOCS / "prazos.ics").write_text("\r\n".join(linhas) + "\r\n", encoding="utf-8")
    gerar_ics_individuais(itens)


def _ics_texto(t):
    return (t or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ics_dobrar(linha):
    """Linhas de até 75 octetos (RFC 5545): a continuação começa com espaço."""
    partes, atual = [], ""
    for c in linha:
        if len((atual + c).encode()) > 73:
            partes.append(atual)
            atual = " "
        atual += c
    return "\r\n".join(partes + [atual])


def gerar_ics_individuais(itens):
    """docs/ics/<id>.ics: um evento no dia do prazo, com lembrete 3 dias antes, para
    o botão "Outlook/Apple" da página da oportunidade. Arquivos de itens que saíram
    da lista são apagados."""
    pasta = DOCS / "ics"
    pasta.mkdir(exist_ok=True)
    for velho in pasta.glob("*.ics"):
        velho.unlink()
    for i in itens:
        if not i["prazo"]:
            continue
        dia = i["prazo"].replace("-", "")
        fim = (dt.date.fromisoformat(i["prazo"]) + dt.timedelta(days=1)).strftime("%Y%m%d")
        linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Radar de Oportunidades//PT-BR", "BEGIN:VEVENT",
                  f"UID:{i['id']}@radar-oportunidades", f"DTSTAMP:{HOJE.strftime('%Y%m%d')}T000000Z",
                  f"DTSTART;VALUE=DATE:{dia}", f"DTEND;VALUE=DATE:{fim}",
                  "SUMMARY:" + _ics_texto("Prazo: " + i["titulo"][:180]),
                  "DESCRIPTION:" + _ics_texto("Prazo estimado pelo Radar de Oportunidades. Confira no edital: " + i["link"]),
                  "URL:" + i["link"], "BEGIN:VALARM", "TRIGGER:-P3D", "ACTION:DISPLAY",
                  "DESCRIPTION:" + _ics_texto("Faltam 3 dias: " + i["titulo"][:150]), "END:VALARM",
                  "END:VEVENT"] + vevento_do_evento(i) + ["END:VCALENDAR"]
        (pasta / f"{i['id']}.ics").write_text("\r\n".join(map(_ics_dobrar, linhas)) + "\r\n", encoding="utf-8")


COLETA = {"rss": "RSS", "plone": "API", "wordpress": "API", "html": "HTML", "blocos": "HTML",
          "nuxt": "HTML (dados da página)", "programa": "HTML (página do programa)", "pagina-evento": "HTML",
          "sigaa": "HTML (lista do SIGAA)"}


def pagina_da_fonte(fonte):
    """Página oficial de editais para pessoas (não o feed nem a API): o campo
    "pagina" da fonte ou, na falta dele, o endereço sem o caminho do feed."""
    if fonte.get("pagina"):
        return fonte["pagina"]
    url = fonte.get("url") or ""
    if fonte.get("formato") == "rss":
        url = re.sub(r"/gateway/plugin/AnnouncementFeedGatewayPlugin/\w+$", "/announcement", url)
        url = re.sub(r"/(feed|rss)/?$", "/", url, flags=re.I)
    return url


def gerar_fontes(con, cfg_fontes, publicados):
    """docs/fontes.json: por fonte, a página oficial, o tipo de coleta, a última
    leitura, os itens analisados e os abertos publicados, e o status."""
    abertos = {}
    for i in publicados:
        abertos[i["fonte"]] = abertos.get(i["fonte"], 0) + 1
    leituras = {l["nome"]: l for l in con.execute("SELECT * FROM fontes")}
    lista = []
    for f in cfg_fontes:
        l = leituras.get(f["nome"])
        ativa = f.get("ativa", True)
        status = "desativada" if not ativa else ("sem leitura" if not l or not l["lida_em"]
                                                  else "erro" if l["erro"] else "ok")
        lista.append({
            "nome": f["nome"], "pagina": pagina_da_fonte(f), "coleta": COLETA.get(f.get("formato") or "html", "HTML"),
            "uf": f.get("uf") or None, "alcance": f.get("alcance") or "nacional",
            "lida_em": l["lida_em"] if l else None, "analisados": l["analisados"] if l else None,
            "abertos": abertos.get(f["nome"], 0), "status": status,
            "erro": (l["erro"] if l and ativa else None) or (f.get("motivo") if not ativa else None),
            "falhas_seguidas": l["falhas"] if l and ativa else 0,
        })
    (DOCS / "fontes.json").write_text(json.dumps({"gerado_em": agora_utc(), "fontes": lista}, ensure_ascii=False,
                                                 indent=1), encoding="utf-8")


ORDEM_QUALIS = ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4", "C"]


def carregar_qualis():
    """docs/qualis (gerado por ferramentas/qualis.py): ISSN -> {área CAPES: estrato}
    e área do Radar -> áreas CAPES. Sem os arquivos, devolve tabelas vazias."""
    pasta = DOCS / "qualis"
    try:
        indice = json.loads((pasta / "indice.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}, {}
    por_issn, arquivos = {}, {x["arquivo"]: x["area"] for v in indice["areas"].values() for x in v}
    for arquivo, area in arquivos.items():
        try:
            for issn, _titulo, estrato in json.loads((pasta / arquivo).read_text(encoding="utf-8"))["revistas"]:
                por_issn.setdefault(issn, {})[area] = estrato
        except (OSError, ValueError):
            continue
    mapa = {r: [x["area"] for x in v] for r, v in indice["areas"].items()}
    return por_issn, mapa


def qualis_do_item(item, fonte, areas, qualis):
    """Para chamadas de revistas (fonte com "issn"): o melhor estrato Qualis em cada
    área do Radar do item, ex.: [{"area": "Turismo", "estrato": "A4"}]."""
    por_issn, mapa = qualis
    issns = fonte.get("issn") or []
    if not issns or not por_issn:
        return []
    radar = [a for a in item["areas"] if a in mapa] or ([fonte["area_padrao"]] if fonte.get("area_padrao") in mapa else [])
    saida = []
    for a in radar:
        estratos = [por_issn.get(i, {}).get(capes) for i in issns for capes in mapa[a]]
        estratos = [e for e in estratos if e in ORDEM_QUALIS]
        if estratos:
            saida.append({"area": areas.get(a, {}).get("nome", a), "estrato": min(estratos, key=ORDEM_QUALIS.index)})
    return saida


# Ordem das grandes áreas na tabela da CAPES (o site agrupa os filtros assim).
GRANDES_AREAS = ["Ciências Exatas e da Terra", "Ciências Biológicas", "Engenharias", "Ciências da Saúde",
                 "Ciências Agrárias", "Ciências Sociais Aplicadas", "Ciências Humanas",
                 "Linguística, Letras e Artes", "Multidisciplinar"]


def gerar_numeros(con, cfg_fontes, areas):
    """docs/numeros.json: números do catálogo para a página "Números do Radar".
    Só conta oportunidades e fontes, sem nenhum dado de quem usa o site. Lê o
    dados.json recém-gerado, para os números baterem com o que o site mostra."""
    publicados = json.loads((DOCS / "dados.json").read_text(encoding="utf-8"))["itens"]
    def contar(chaves):
        n = {}
        for c in chaves:
            if c:
                n[c] = n.get(c, 0) + 1
        return dict(sorted(n.items(), key=lambda x: (-x[1], x[0])))
    grupos = grandes_areas(areas)
    por_grande = {g: sum(1 for i in publicados if set(i.get("areas") or []) & set(slugs)) for g, slugs in grupos.items()}
    por_mes = contar((l["coletado_em"] or "")[:7] for l in con.execute("SELECT coletado_em FROM oportunidades"))
    ativas = [f for f in cfg_fontes if f.get("ativa", True)]
    lidas = {l["nome"] for l in con.execute("SELECT nome FROM fontes WHERE lida_em IS NOT NULL AND (erro IS NULL OR erro = '')")}
    numeros = {
        "gerado_em": agora_utc(),
        "abertas": len(publicados),
        "com_prazo": sum(1 for i in publicados if i.get("prazo")),
        "todas_as_areas": sum(1 for i in publicados if "geral" in (i.get("areas") or [])),
        "por_grande_area": por_grande,
        "por_tipo": contar(TIPOS_EM_BREVE.get(i.get("tipo"), i.get("tipo")) for i in publicados),
        "por_alcance": contar(i.get("alcance") or "nacional" for i in publicados),
        "por_uf": contar(i.get("uf") for i in publicados if (i.get("alcance") or "") in ("estadual", "regional")),
        "por_publico": contar(p for i in publicados for p in (i.get("publico") or [])),
        "fontes": {"cadastradas": len(cfg_fontes), "ativas": len(ativas),
                   "lidas_na_ultima_coleta": sum(1 for f in ativas if f["nome"] in lidas)},
        # Desde o início do registro (nov/2026), quantas oportunidades o robô registrou por mês.
        "registradas": sum(por_mes.values()),
        "registradas_por_mes": dict(sorted(por_mes.items())),
        # Cobertura de cada área: abertas, registradas nos últimos COBERTURA_DIAS dias e fontes.
        "cobertura_dias": COBERTURA_DIAS,
        "cobertura": cobertura(con, areas, publicados),
    }
    (DOCS / "numeros.json").write_text(json.dumps(numeros, ensure_ascii=False, indent=1), encoding="utf-8")
    return numeros


COBERTURA_DIAS = 90


def cobertura(con, areas, publicados, dias=COBERTURA_DIAS):
    """Para cada área: abertas hoje no site, registradas nos últimos "dias" dias e
    quantas fontes trouxeram essas registradas. Mede onde a base ainda é fraca."""
    corte = (HOJE - dt.timedelta(days=dias)).isoformat()
    registradas, fontes = {}, {}
    for l in con.execute("SELECT areas, fonte FROM oportunidades WHERE coletado_em >= ?", (corte,)):
        for a in json.loads(l["areas"] or "[]"):
            registradas[a] = registradas.get(a, 0) + 1
            fontes.setdefault(a, set()).add(l["fonte"])
    linhas = []
    for grande, slugs in grandes_areas(areas).items():
        for a in slugs:
            linhas.append({"area": a, "nome": areas[a]["nome"], "grande_area": grande,
                           "abertas": sum(1 for i in publicados if a in (i.get("areas") or [])),
                           "registradas": registradas.get(a, 0), "fontes": len(fontes.get(a, ()))})
    return linhas


def mostrar_cobertura(linhas):
    """Tabela no terminal (comando "cobertura"), das áreas mais fracas para as mais fortes."""
    print(f"{'área':45} abertas  {COBERTURA_DIAS}d  fontes")
    for c in sorted(linhas, key=lambda c: (c["fontes"], c["registradas"], c["abertas"], c["nome"])):
        print(f"{c['nome'][:45]:45} {c['abertas']:7} {c['registradas']:4} {c['fontes']:7}")
    sem = [c["nome"] for c in linhas if not c["fontes"]]
    print(f"\n{len(linhas)} áreas; {len(sem)} sem nenhuma fonte nos últimos {COBERTURA_DIAS} dias"
          + (": " + ", ".join(sem) if sem else ""))


def grandes_areas(areas):
    """Grande área (config/areas.yaml) -> áreas em ordem alfabética do nome."""
    grupos = {}
    for slug, a in sorted(areas.items(), key=lambda x: norm(x[1]["nome"])):
        grupos.setdefault(a.get("grande_area") or "Outras", []).append(slug)
    ordem = GRANDES_AREAS + sorted(g for g in grupos if g not in GRANDES_AREAS)
    return {g: grupos[g] for g in ordem if g in grupos}


def gerar_site(itens, areas, cfg_fontes=()):
    """docs/index.html (modelo_site.html com os dados embutidos), docs/dados.json e
    docs/prazos.ics. As demais páginas de docs/ (conta, oportunidade, privacidade)
    são estáticas e leem dados.json no navegador."""
    DOCS.mkdir(exist_ok=True)
    # "id" é estável (hash do link, a chave do banco): usado pelos favoritos e
    # por oportunidade.html?id=...
    campos = ("id", "titulo", "link", "fonte", "tipo", "areas", "prazo", "coletado_em",
              "uf", "alcance", "idioma", "alterado_em", "marcadores", "valor", "objeto",
              "elegibilidade", "divulgado_por", "evento", "divulgadores", "leitura", "ficha", "prazos_anteriores")
    # Qualis/CAPES das chamadas de revistas (fontes com "issn" em fontes.yaml)
    fontes, qualis = {f["nome"]: f for f in cfg_fontes}, carregar_qualis()
    classif = carregar_classificacao()
    # Só entra o que leva à página ou ao PDF da chamada (não à listagem da fonte).
    itens = [i for i in itens if link_direto(i["link"], fontes.get(i["fonte"], {}))]
    dados = json.dumps({
        "atualizado": HOJE.strftime("%d/%m/%Y"),
        "atualizado_em": agora_utc(),
        "areas": {s: a["nome"] for s, a in areas.items()},
        "grandes_areas": grandes_areas(areas),
        # Termos de cada área (sem acento): o site sugere áreas a partir do ORCID.
        "areas_termos": {s: sorted({norm(t) for t in a["termos"]}) for s, a in areas.items()},
        "itens": [dict({k: i.get(k) for k in campos}, tipo=TIPOS_EM_BREVE.get(i["tipo"], i["tipo"]),
                       qualis=qualis_do_item(i, fontes.get(i["fonte"], {}), areas, qualis),
                       publico=i.get("publico") if i.get("publico") is not None else
                       publico_do_item(norm(i["titulo"] + " " + (i.get("contexto") or "")), i["tipo"], classif,
                                       fontes.get(i["fonte"])))
                  for i in itens],
    }, ensure_ascii=False)
    # O aplicativo lê dados.json (atualizável pelo service worker); a cópia
    # embutida no HTML é a reserva quando o arquivo não pode ser lido.
    (DOCS / "dados.json").write_text(dados, encoding="utf-8")
    modelo = (RAIZ / "modelo_site.html").read_text(encoding="utf-8")
    pagina = modelo.replace("/*DADOS*/null", dados.replace("</", "<\\/"))
    (DOCS / "index.html").write_text(pagina, encoding="utf-8")
    gerar_ics(itens)
    print(f"site: {DOCS / 'index.html'} ({len(itens)} oportunidades abertas, "
          f"{sum(1 for i in itens if not i['prazo'])} sem prazo)")
    return itens


def sondar(url):
    """Mostra o que o coletor HTML enxerga numa página, para calibrar uma fonte
    nova (padrao_link): links agrupados pelo começo do endereço, com exemplos."""
    from collections import Counter
    bruto = baixar(url)
    sopa = BeautifulSoup(bruto, "html.parser")
    links = []
    for a in sopa.find_all("a", href=True):
        link = urljoin(url, a["href"]).split("#")[0]
        texto = limpar(a.get_text(" ")) or titulo_do_cartao(a)
        links.append((link, texto))
    scripts = len(sopa.find_all("script"))
    print(f"{url}\n{len(bruto)} bytes, {len(links)} links, {scripts} scripts")
    if len(links) < 5 and scripts:
        print("Poucos links e muitos scripts: a lista provavelmente é montada por JavaScript.")
    def prefixo(link):
        partes = urlparse(link)
        return partes.netloc + "/".join(partes.path.split("/")[:3])
    grupos = Counter(prefixo(l) for l, _ in links)
    for grupo, n in grupos.most_common(12):
        print(f"\n[{n}] {grupo}")
        for l, t in [x for x in links if prefixo(x[0]) == grupo][:4]:
            marca = " *" if GERAL.search(norm(t)) else ""
            print(f"    {t[:70]!r} -> {l}{marca}")
    print("\n* = o texto parece oportunidade (o coletor aceitaria sem padrao_link)")


def avisar_telegram(novos):
    """Opcional: só envia se TELEGRAM_TOKEN e TELEGRAM_CHAT estiverem definidos."""
    token, chat = os.environ.get("TELEGRAM_TOKEN"), os.environ.get("TELEGRAM_CHAT")
    if not (token and chat and novos):
        return
    corpo = "\n\n".join(f"{n['titulo']}\n{br(n['prazo'])}\n{n['link']}" for n in novos[:10])
    if len(novos) > 10:
        corpo += f"\n\n… e mais {len(novos) - 10} no site."
    requests.post(f"https://api.telegram.org/bot{token}/sendMessage", timeout=30,
                  data={"chat_id": chat, "text": "Novas oportunidades\n\n" + corpo,
                        "disable_web_page_preview": "true"})


# ------------------------------------------------------------------- main

def relatorio_fontes(leitura, publicados):
    """Tabela por fonte: itens analisados nesta leitura, abertos publicados e erro."""
    abertos = {}
    for i in publicados:
        abertos[i["fonte"]] = abertos.get(i["fonte"], 0) + 1
    print(f"\n{'fonte':34} {'analisados':>10} {'abertos':>8} {'sem prazo':>9}  status")
    for nome, r in leitura.items():
        sem = sum(1 for i in publicados if i["fonte"] == nome and not i["prazo"])
        print(f"{nome[:34]:34} {r['analisados']:>10} {abertos.get(nome, 0):>8} {sem:>9}  {r['erro'] or 'ok'}")
    SAIDA.mkdir(exist_ok=True)
    (SAIDA / "leitura-fontes.json").write_text(json.dumps(
        {n: dict(r, abertos=abertos.get(n, 0)) for n, r in leitura.items()}, ensure_ascii=False, indent=1),
        encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="Radar de Oportunidades")
    ap.add_argument("comando", choices=["coletar", "detalhar", "gerar", "tudo", "sondar", "cobertura"],
                    help="detalhar: só relê as páginas dos editais pendentes; "
                         "cobertura: abertas, registradas e fontes de cada área; "
                         "sondar URL: mostra os links de uma página para calibrar uma fonte")
    ap.add_argument("url", nargs="?", help="endereço para o comando sondar")
    ap.add_argument("--limite", type=int, default=60,
                    help="máximo de páginas de edital lidas por execução")
    ap.add_argument("--perfil", default="valber", help="perfil definido em config/areas.yaml")
    ap.add_argument("--areas", help="áreas separadas por vírgula (substitui o perfil)")
    ap.add_argument("--fontes", default="config/fontes.yaml")
    args = ap.parse_args()
    if args.comando == "sondar":
        if not args.url:
            sys.exit("uso: python radar.py sondar https://endereco-da-listagem")
        return sondar(args.url)

    cfg = yaml.safe_load((RAIZ / "config" / "areas.yaml").read_text(encoding="utf-8"))
    areas = juntar_termos(cfg["areas"])
    escolhidas = (args.areas.split(",") if args.areas else
                  list(areas) if args.perfil == "todos" else cfg["perfis"][args.perfil])
    desconhecidas = [a for a in escolhidas if a not in areas]
    if desconhecidas:
        sys.exit(f"Áreas não cadastradas em config/areas.yaml: {desconhecidas}")

    if args.comando == "cobertura":
        publicados = json.loads((DOCS / "dados.json").read_text(encoding="utf-8"))["itens"]
        return mostrar_cobertura(cobertura(abrir_db(), areas, publicados))

    falhas, leitura = [], {}
    if args.comando == "detalhar":
        fontes = yaml.safe_load((RAIZ / args.fontes).read_text(encoding="utf-8"))["fontes"]
        enriquecer(abrir_db(), areas, fontes, args.limite)
    if args.comando in ("coletar", "tudo"):
        fontes = yaml.safe_load((RAIZ / args.fontes).read_text(encoding="utf-8"))["fontes"]
        novos, falhas, leitura = coletar(fontes, areas)
        avisar_telegram(novos)
    if args.comando in ("gerar", "tudo"):
        con = abrir_db()
        cfg_fontes = yaml.safe_load((RAIZ / args.fontes).read_text(encoding="utf-8"))["fontes"]
        aplicar_manuais(con, carregar_manuais())
        atualizar_metadados(con, cfg_fontes, areas)
        itens = abertas(con)
        publicados = gerar_site(itens, areas, cfg_fontes)
        gerar_fontes(con, cfg_fontes, publicados)
        gerar_numeros(con, cfg_fontes, areas)
        gerar_newsletter(itens, areas, args.perfil, escolhidas)
        if leitura:
            relatorio_fontes(leitura, publicados)
    # Falha passageira não gera aviso. Só termina com erro (e o GitHub avisa por
    # e-mail) quando uma fonte falha em 3 execuções seguidas. Ver saida/falhas.txt.
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
