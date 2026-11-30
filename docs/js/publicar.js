// publicar.html: busca de revistas no Qualis/CAPES (docs/qualis/*.json, gerados por
// ferramentas/qualis.py) e o guia de periódicos de Sistemas de Informação
// (docs/publicar/guia-si.json, curadoria docente). Página aberta, sem conta.
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
const NOMES = { "administracao-publica": "Administração pública", "economia": "Economia", "direito": "Direito",
  "sistemas-de-informacao": "Sistemas de informação", "turismo": "Turismo", "engenharia-de-pesca": "Engenharia de pesca",
  "engenharia-de-producao": "Engenharia de produção", "biologia": "Biologia" };
const MAX = 80;  // resultados mostrados de uma vez
const norm = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// "REVISTA DE SISTEMAS DE INFORMAÇÃO" -> "Revista de Sistemas de Informação"; "CIÊNCIAS BIOLÓGICAS II" mantém o II.
const MINUSCULAS = new Set("a o as os e é de da do das dos em no na nos nas para por com sem à às ao aos of and the in on for to y del la las los el en".split(" "));
// Siglas: as de sempre com vogal (ACM, IEEE…) e as sem vogal (BMC, NPJ, RSC…); "2d" -> "2D".
const SIGLAS = new Set("acm acs ieee ais siam iet ifac asme asce sae iop aip aci epj plos sbc ufrgs ufsc usp unicamp fgv ibict anpad anpec ipea ojs ict ai".split(" "));
const ESPECIAIS = { isys: "iSys" };
const capitular = t => t.toLowerCase().split(/(\s+)/).map((p, n) => {
  if (/^(i{1,3}|iv|v|vi{0,3})$/.test(p)) return p.toUpperCase();
  const nucleo = p.replace(/[^\p{L}\p{N}]/gu, "");
  if (ESPECIAIS[nucleo]) return p.replace(nucleo, ESPECIAIS[nucleo]);
  if (SIGLAS.has(nucleo) || /^\d+d$/.test(nucleo) || (/^\p{L}{2,5}$/u.test(nucleo) && !/[aeiouyàáâãäéêëíîïóôõöúûü]/.test(nucleo))) return p.toUpperCase();
  if (n > 0 && MINUSCULAS.has(p)) return p;
  return p.replace(/(^|[/(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
}).join("");
const selo = estrato => el("span", { class: "etq estrato estrato-" + (estrato ? estrato[0].toLowerCase() : "nd"),
  texto: estrato || "Sem Qualis", title: estrato ? "Qualis/CAPES 2021–2024" : "Não localizada na área de Computação" });

// ------------------------------------------------------------- busca Qualis
async function busca() {
  const area = $("qualis-area"), estrato = $("qualis-estrato"), campo = $("qualis-busca");
  const lista = $("qualis-lista"), total = $("qualis-total");
  let indice;
  try { indice = await (await fetch("qualis/indice.json")).json(); }
  catch (e) { total.textContent = "Não foi possível carregar o Qualis. Verifique a conexão."; return; }
  area.append(...Object.keys(indice.areas).map(a => el("option", { value: a, texto: NOMES[a] || a })));
  const pedida = new URLSearchParams(location.search).get("area");
  // Sem área no endereço, abre em Sistemas de informação (a do guia abaixo).
  if (pedida && indice.areas[pedida]) area.value = pedida;
  else if (indice.areas["sistemas-de-informacao"]) area.value = "sistemas-de-informacao";
  const cache = new Map();
  async function revistas(a) {
    if (!cache.has(a)) {
      const partes = await Promise.all(indice.areas[a].map(x => fetch("qualis/" + x.arquivo).then(r => r.json())));
      // [issn, título, estrato, área CAPES], com o título já sem acento para buscar
      cache.set(a, partes.flatMap(p => p.revistas.map(r => [...r, p.area, norm(r[1])])));
    }
    return cache.get(a);
  }
  let vez = 0;
  async function desenhar() {
    const minha = ++vez;
    total.textContent = "Carregando…";
    let todas;
    try { todas = await revistas(area.value); } catch (e) { total.textContent = "Não foi possível carregar esta área."; return; }
    if (minha !== vez) return;  // a pessoa já mudou a busca
    const termo = norm(campo.value.trim()), issn = termo.replace(/[^0-9x]/g, "");
    const areasCapes = [...new Set(indice.areas[area.value].map(x => capitular(x.area)))].join("; ");
    if (!termo && !estrato.value) {
      // A tabela da CAPES traz toda revista em que os programas da área publicaram
      // (até de outras áreas): sem busca, a lista solta confundiria.
      total.textContent = `${todas.length.toLocaleString("pt-BR")} revistas classificadas em ${areasCapes}. ` +
        "Digite parte do título, um tema ou o ISSN, ou escolha um estrato.";
      lista.replaceChildren();
      return;
    }
    const achadas = todas.filter(r => (!estrato.value || r[2] === estrato.value)
      && (!termo || r[4].includes(termo) || (issn.length >= 4 && r[0].replace("-", "").toLowerCase().includes(issn))));
    total.textContent = `${achadas.length.toLocaleString("pt-BR")} revista(s) em ${areasCapes}` +
      (achadas.length > MAX ? `. Mostrando as ${MAX} primeiras (pelo estrato): refine pelo título ou pelo estrato.` : ".");
    lista.replaceChildren(...achadas.slice(0, MAX).map(r => el("li", {},
      el("div", {}, el("strong", { texto: capitular(r[1]) }),
        el("div", { class: "areas", texto: `ISSN ${r[0]}` + (indice.areas[area.value].length > 1 ? ` · ${capitular(r[3])}` : "") })),
      selo(r[2]))));
  }
  let espera;
  campo.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(desenhar, 200); });
  area.addEventListener("change", desenhar);
  estrato.addEventListener("change", desenhar);
  $("form-qualis").addEventListener("submit", ev => { ev.preventDefault(); desenhar(); });
  desenhar();
}

// --------------------------------------------------------------- guia de SI
async function guia() {
  const destino = $("guia-si");
  let g;
  try { g = await (await fetch("publicar/guia-si.json")).json(); }
  catch (e) { destino.replaceChildren(el("p", { class: "areas", texto: "Não foi possível carregar o guia." })); return; }
  const porNome = new Map(g.revistas.flatMap(r => [[r.nome, r], [r.sigla, r]]).filter(([k]) => k));
  const qualis = r => r.qualis ? `Qualis ${r.qualis} em Computação` : "Sem Qualis em Computação";
  const cartao = r => el("li", { class: "revista" },
    el("div", { class: "revista-topo" }, el("strong", { texto: r.nome }), selo(r.qualis)),
    el("div", { class: "areas", texto: [r.issn.length ? "ISSN " + r.issn.join(" / ") : "ISSN a confirmar",
                                        r.origem === "internacional" ? "Internacional" : "Nacional"].join(" · ") }),
    el("p", { texto: r.perfil }),
    el("p", { class: "areas" }, el("strong", { texto: "Temas: " }), r.temas),
    el("p", { class: "areas" }, el("strong", { texto: "Orientação: " }), r.orientacao));
  const listaDe = (nomes, notas = {}) => el("ul", { class: "lista-revistas" }, ...nomes.map(n => {
    const r = porNome.get(n);
    return r ? el("li", {}, el("div", {}, el("strong", { texto: r.nome }),
      el("div", { class: "areas", texto: qualis(r) + (notas[n] ? ` · ${notas[n]}` : "") })), selo(r.qualis))
      : el("li", { texto: n });
  }));
  const bloco = (titulo, aberto, ...miolo) => el("details", { class: "sanfona", open: aberto },
    el("summary", {}, el("span", { texto: titulo })), el("div", { class: "miolo" }, ...miolo));

  // Por tipo de trabalho: escolhe o tipo e vê as revistas recomendadas.
  const tipo = el("select", { id: "guia-tipo" }, ...g.por_tipo.map((t, n) => el("option", { value: String(n), texto: t.tipo })));
  const recomendadas = el("div", { "aria-live": "polite" });
  const mostrarTipo = () => recomendadas.replaceChildren(listaDe(g.por_tipo[+tipo.value].revistas));
  tipo.addEventListener("change", mostrarTipo); mostrarTipo();

  destino.replaceChildren(
    el("p", { class: "areas", texto: `Curadoria: ${g.curadoria} · ${g.revistas.length} periódicos · atualizado em ${RC.fmtData.format(RC.dataLocal(g.data))}` }),
    el("p", { texto: g.apresentacao }),
    el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto: g.aviso_qualis })),
    bloco("Qual revista para o meu trabalho?", true,
      el("label", { class: "campo" }, "Tipo de trabalho", tipo), recomendadas),
    bloco("Percurso em três níveis", false, ...g.niveis.flatMap(n => [
      el("h3", { texto: `Nível ${n.nivel} – ${n.titulo}` }), el("p", { class: "areas", texto: n.descricao }), listaDe(n.revistas, n.notas || {})])),
    bloco(`Todas as revistas nacionais (${g.revistas.filter(r => r.origem === "nacional").length})`, false,
      el("ul", { class: "lista-revistas detalhada" }, ...g.revistas.filter(r => r.origem === "nacional").map(cartao))),
    bloco(`Todas as revistas internacionais (${g.revistas.filter(r => r.origem === "internacional").length})`, false,
      el("ul", { class: "lista-revistas detalhada" }, ...g.revistas.filter(r => r.origem === "internacional").map(cartao))),
    bloco("Estratégia para o TCC: revista-alvo e alternativa", false,
      el("p", { texto: g.estrategia_tcc.texto + ":" }), el("ul", {}, ...g.estrategia_tcc.formas.map(f => el("li", { texto: f })))),
    bloco("Do TCC ao artigo em 15 passos", false, el("ol", {}, ...g.roteiro.map(p => el("li", { texto: p })))),
    bloco("Cuidados antes da submissão", false,
      el("p", { texto: "Antes de qualquer submissão, estudante e orientador verificam:" }),
      el("ul", { class: "lista-ok" }, ...g.cuidados.map(c => el("li", { html: RC.I.check }, el("span", { texto: c }))))),
    el("p", { class: "areas", texto: g.nota_ia }));
}

busca();
guia();
FB.montarTopo().catch(() => null);
