// admin.html: painel de quem administra (admins/{uid}, criado à mão no console).
// Mostra só números: contas com perfil (contador anônimo estatisticas/contas),
// ideias do mural por situação, sugestões anônimas e os números do robô.
// Nenhum perfil é lido; as regras do Firestore só liberam isto para admins.
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
const fmt = n => Number(n || 0).toLocaleString("pt-BR");
const STATUS = window.RADAR_IDEIAS.STATUS;
const TIPOS_SUGESTAO = { ideia: "Ideia", problema: "Problema", elogio: "Elogio", outro: "Outro" };

function barras(linhas) {
  const maior = Math.max(1, ...linhas.map(l => l.n));
  const ul = el("ul", { class: "barras" }, ...linhas.map(l => {
    const faixa = el("span", { class: "barra-faixa", "aria-hidden": "true" });
    faixa.style.setProperty("--p", Math.round(100 * l.n / maior) + "%");
    return el("li", {}, el("div", {}, el("span", { class: "barra-rotulo", texto: l.rotulo }),
      el("span", { class: "barra-num", texto: fmt(l.n) }), faixa));
  }));
  return linhas.length ? ul : el("p", { class: "areas", texto: "Nada por enquanto." });
}

const destaque = (n, rotulo) => el("li", {}, el("div", {}, el("strong", { texto: fmt(n) }), el("span", { texto: rotulo })));

const secao = (id, titulo, ...filhos) =>
  el("section", { class: "painel", "aria-labelledby": id }, el("h2", { id, texto: titulo }), ...filhos);

function blocoContas(c) {
  if (!c) {
    return secao("t-contas", "Contas com perfil",
      el("p", { class: "aviso", texto: "O contador ainda não existe. Ele aparece quando alguém cria, apaga ou muda o vínculo do perfil, " +
        "depois que as regras novas forem publicadas. Para começar do número certo, crie no console o documento " +
        "estatisticas/contas com o total atual (veja o README)." }));
  }
  const por = Object.entries(c.por_vinculo || {}).filter(([, n]) => n > 0)
    .map(([k, n]) => ({ rotulo: RC.VINCULOS[k] || k, n })).sort((a, b) => b.n - a.n);
  return secao("t-contas", "Contas com perfil",
    el("ul", { class: "destaques-numeros" },
      destaque(c.perfis, "perfis criados")),
    el("h3", { texto: "Por vínculo principal" }), barras(por),
    el("p", { class: "areas", texto: "Conta quem criou o perfil (aceitou os termos). Quem só fez login e não terminou o cadastro " +
      "aparece apenas no console do Firebase, em Authentication." }));
}

function blocoIdeias(r) {
  const linhas = Object.keys(STATUS).map(k => ({ rotulo: STATUS[k], n: r[k] || 0 }));
  return secao("t-ideias", "Mural de ideias",
    el("ul", { class: "destaques-numeros" },
      destaque(r.total, "ideias no mural")),
    barras(linhas), el("p", {}, el("a", { href: "ideias.html", texto: "Abrir o mural para responder" })));
}

function blocoSugestoes(s) {
  const lista = el("ul", { class: "lista-sugestoes" }, ...s.itens.map(x => el("li", {},
    el("p", { class: "areas" }, `${TIPOS_SUGESTAO[x.tipo] || x.tipo}` + (x.nota ? ` · nota ${x.nota}` : "") +
      (x.pagina ? ` · ${x.pagina}` : "") + (x.criado_em ? ` · ${RC.fmtData.format(x.criado_em)}` : "")),
    el("p", { texto: x.texto }))));
  return secao("t-sugestoes", "Sugestões da fase de testes",
    el("ul", { class: "destaques-numeros" },
      destaque(s.total, "sugestões recebidas")),
    s.itens.length ? el("h3", { texto: `As ${s.itens.length} mais recentes` }) : "",
    s.itens.length ? lista : el("p", { class: "areas", texto: "Nenhuma sugestão por enquanto." }),
    el("p", { class: "areas", texto: "As sugestões são anônimas, sem nome, e-mail nem identificador de conta." }));
}

async function blocoRobo() {
  try {
    const r = await fetch("numeros.json", { cache: "no-cache" });
    const d = await r.json();
    const ativas = d.fontes && d.fontes.ativas;
    return secao("t-robo", "Catálogo",
      el("ul", { class: "destaques-numeros" },
        destaque(d.abertas, "oportunidades abertas"),
        ativas != null ? destaque(ativas, "fontes ativas") : ""),
      el("p", {}, el("a", { href: "numeros.html", texto: "Ver todos os números do catálogo" }), " · ",
        el("a", { href: "fontes.html", texto: "Saúde das fontes" })));
  } catch (e) {
    return "";
  }
}

async function principal() {
  await FB.montarTopo();
  const painel = $("painel");
  if (!FB.configurado) return RC.mensagem(painel, "As contas estão desligadas neste site.");
  const u = await FB.usuario();
  if (!u) {
    return painel.replaceChildren(el("p", {}, "Entre com a sua conta para ver o painel. ",
      el("a", { href: "entrar.html?voltar=admin.html", texto: "Entrar" })));
  }
  let admin = false;
  try { admin = await FB.souAdmin(u.uid); } catch (e) { /* sem rede */ }
  if (!admin) {
    return painel.replaceChildren(el("p", { class: "aviso" },
      "Este painel é só para quem administra o Radar. ", el("a", { href: "./", texto: "Voltar às oportunidades" })));
  }
  const partes = await Promise.all([
    FB.lerContadores().then(blocoContas, e => secao("t-contas", "Contas com perfil", el("p", { class: "aviso", texto: FB.traduzErro(e) }))),
    FB.contarIdeias(Object.keys(STATUS)).then(blocoIdeias, e => secao("t-ideias", "Mural de ideias", el("p", { class: "aviso", texto: FB.traduzErro(e) }))),
    FB.lerSugestoes(30).then(blocoSugestoes, e => secao("t-sugestoes", "Sugestões da fase de testes", el("p", { class: "aviso", texto: FB.traduzErro(e) }))),
    blocoRobo(),
  ]);
  painel.replaceChildren(el("div", { class: "grade-numeros" }, ...partes.filter(Boolean)));
}
principal();
