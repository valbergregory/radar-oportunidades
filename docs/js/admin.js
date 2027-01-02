// admin.html: painel de quem administra (admins/{uid}, criado à mão no console).
// Mostra números e as sugestões: contas com perfil (contador anônimo estatisticas/contas),
// ideias do mural por situação, sugestões (anônimas ou com nome, que podem ser
// respondidas e apagadas aqui) e os números do robô.
// Nenhum perfil é lido; as regras do Firestore só liberam isto para admins.
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
const fmt = n => Number(n || 0).toLocaleString("pt-BR");
const plural = (n, um, varios) => Number(n) === 1 ? um : varios;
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
  el("section", { class: "painel", "aria-labelledby": id }, el("h2", { id, texto: titulo, tabindex: "-1" }), ...filhos);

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
      destaque(c.perfis, plural(c.perfis, "perfil criado", "perfis criados"))),
    el("h3", { texto: "Por vínculo principal" }), barras(por),
    el("p", { class: "areas", texto: "Conta quem criou o perfil (aceitou os termos). Quem só fez login e não terminou o cadastro " +
      "aparece apenas no console do Firebase, em Authentication." }));
}

function blocoIdeias(r) {
  const linhas = Object.keys(STATUS).map(k => ({ rotulo: STATUS[k], n: r[k] || 0 }));
  return secao("t-ideias", "Mural de ideias",
    el("ul", { class: "destaques-numeros" },
      destaque(r.total, plural(r.total, "ideia no mural", "ideias no mural"))),
    barras(linhas), el("p", {}, el("a", { href: "ideias.html", texto: "Abrir o mural para responder" })));
}

function itemSugestao(x, aoMudar) {
  const quem = x.uid ? "Com nome" + (x.nome ? ` (${x.nome})` : "") : "Anônima";
  const li = el("li", {},
    el("p", { class: "areas" }, `${TIPOS_SUGESTAO[x.tipo] || x.tipo} · ${quem}` + (x.nota ? ` · nota ${x.nota}` : "") +
      (x.pagina ? ` · ${x.pagina}` : "") + (x.criado_em ? ` · ${RC.fmtData.format(x.criado_em)}` : "")),
    el("p", { texto: x.texto }));
  if (x.resposta) {
    li.append(el("div", { class: "resposta-equipe" },
      el("strong", { texto: "Sua resposta" + (x.respondido_em ? " · " + RC.fmtData.format(x.respondido_em) : "") }), el("p", { texto: x.resposta })));
  }
  const acoes = el("div", { class: "acoes" });
  if (x.uid) {
    // Só as identificadas têm quem leia a resposta (em Minha conta, Minhas sugestões).
    const id = "resp-" + x.id;
    const campo = el("textarea", { id, rows: "3", maxlength: "2000", required: true });
    campo.value = x.resposta || "";
    const form = el("form", { class: "form resposta-form" },
      el("label", { class: "campo", for: id }, x.resposta ? "Editar a resposta" : "Responder", campo),
      el("div", { class: "acoes" }, el("button", { type: "submit", class: "botao botao-primario", texto: "Enviar resposta" })));
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      if (!campo.value.trim()) return campo.focus();
      try { await FB.responderSugestao(x.id, campo.value); await aoMudar("Resposta enviada."); }
      catch (e) { RC.mensagem(form, FB.traduzErro(e)); }
    });
    li.append(form);
  }
  const apagar = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.lixeira + "Apagar" });
  apagar.addEventListener("click", async () => {
    if (!await RC.confirmar("Apagar esta sugestão de vez?", "Apagar")) return apagar.focus();
    try { await FB.apagarSugestao(x.id); await aoMudar("Sugestão apagada."); } catch (e) { RC.mensagem(li, FB.traduzErro(e)); }
  });
  acoes.append(apagar); li.append(acoes);
  return li;
}

function blocoSugestoes(s, aoMudar) {
  const comNome = s.itens.filter(x => x.uid && !x.resposta).length;
  return secao("t-sugestoes", "Sugestões",
    el("ul", { class: "destaques-numeros" },
      destaque(s.total, plural(s.total, "sugestão recebida", "sugestões recebidas")),
      comNome ? destaque(comNome, "com nome esperando resposta") : ""),
    s.itens.length ? el("h3", { texto: s.itens.length === 1 ? "A mais recente" : `As ${s.itens.length} mais recentes` }) : "",
    s.itens.length ? el("ul", { class: "lista-sugestoes" }, ...s.itens.map(x => itemSugestao(x, aoMudar)))
                   : el("p", { class: "areas", texto: "Nenhuma sugestão por enquanto." }),
    el("p", { class: "areas", texto: "As anônimas não têm nome, e-mail nem identificador de conta. As com nome trazem só o nome de exibição e a pessoa lê a resposta em Minha conta." }));
}

async function blocoRobo() {
  try {
    const r = await fetch("numeros.json", { cache: "no-cache" });
    const d = await r.json();
    const ativas = d.fontes && d.fontes.ativas;
    return secao("t-robo", "Catálogo",
      el("ul", { class: "destaques-numeros" },
        destaque(d.abertas, plural(d.abertas, "oportunidade aberta", "oportunidades abertas")),
        ativas != null ? destaque(ativas, plural(ativas, "fonte ativa", "fontes ativas")) : ""),
      el("p", {}, el("a", { href: "numeros.html", texto: "Ver todos os números do catálogo" }), " · ",
        el("a", { href: "fontes.html", texto: "Saúde das fontes" })));
  } catch (e) {
    return "";
  }
}

// Bloco de sugestões: redesenha sozinho depois de responder ou apagar.
function sugestoes(aviso) {
  const aoMudar = async msg => {
    const novo = await sugestoes(msg);
    $("t-sugestoes").closest("section").replaceWith(novo);
    $("t-sugestoes").focus?.();
  };
  return FB.lerSugestoes(30).then(s => {
    const b = blocoSugestoes(s, aoMudar);
    if (aviso) b.insertBefore(el("p", { class: "msg ok", role: "status", texto: aviso }), b.children[1]);
    return b;
  }, e => secao("t-sugestoes", "Sugestões", el("p", { class: "aviso", texto: FB.traduzErro(e) })));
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
    sugestoes(),
    blocoRobo(),
  ]);
  painel.replaceChildren(el("div", { class: "grade-numeros" }, ...partes.filter(Boolean)));
}
principal();
