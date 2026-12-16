// Complemento do index quando há contas: Entrar/Minha conta, estrela de
// favorito nos cartões, filtro "Meus favoritos", seção "Acompanhando" no topo,
// selo "Mudou desde a sua última visita" e preferências da conta nos filtros.
import * as FB from "./firebase.js";
import { listaAcompanhando, seloMudou } from "./acompanhar.js";
const RC = window.RC, radar = window.radar, $ = id => document.getElementById(id);

async function principal() {
  const u = await FB.montarTopo();
  if (!u) return;
  const favoritos = new Map();  // item_id -> { criado_em, acompanhar, visto_em }
  let perfil = null;
  const carregarFavoritos = async () => {
    favoritos.clear();
    for (const f of await FB.listarFavoritos(u.uid)) favoritos.set(f.item_id, f);
  };
  try {
    const [, p] = await Promise.all([carregarFavoritos(), FB.lerPerfil(u.uid)]);
    perfil = p;
  } catch (e) { aviso(FB.traduzErro(e), false); }

  // Seção "Para os seus grupos": oportunidades que combinam com os grupos de
  // pesquisa e de extensão da pessoa (js/grupos-regras.js), com as novas desde a
  // última visita a "Meus grupos".
  async function desenharGrupos() {
    const dados = radar.dados();
    if (!dados) return setTimeout(desenharGrupos, 500);
    let grupos = [];
    try {
      await new Promise(ok => { const s = document.createElement("script"); s.src = "js/grupos-regras.js"; s.onload = s.onerror = ok; document.head.append(s); });
      grupos = await FB.listarGrupos(u.uid);
    } catch (e) { return; }
    const G = window.RADAR_GRUPOS, secao = $("para-grupos");
    if (!G || !secao || !grupos.length) return;  // index antigo (antes da próxima coleta) não tem a seção
    const nomes = { ...dados.areas, geral: "Geral" };
    const linhas = grupos.map(g => {
      const c = G.combinar(dados.itens, g, nomes), novas = c.filter(x => G.nova(x.item, g)).length;
      return c.length ? RC.el("li", {},
        RC.el("div", {}, RC.el("a", { href: "grupos.html#grupo-" + g.id, texto: g.nome }),
          novas ? RC.el("span", {}, " ", RC.el("span", { class: "selo-mudou", texto: novas === 1 ? "1 nova" : novas + " novas" })) : null,
          RC.el("div", { class: "areas", texto: c.slice(0, 2).map(x => x.item.titulo).join(" · ") + (c.length > 2 ? " · …" : "") })),
        RC.el("span", { class: "contagem longe", texto: c.length + (c.length === 1 ? " oportunidade" : " oportunidades") })) : null;
    }).filter(Boolean);
    if (!linhas.length) return;
    secao.replaceChildren(RC.el("h2", { id: "titulo-grupos", html: RC.I.pessoa }, "Para os seus grupos"),
      RC.el("ul", { class: "lista-acompanhando" }, ...linhas));
    secao.hidden = false;
  }

  // Seção "Para os seus estudos": eventos e chamadas que combinam com os
  // trabalhos da pessoa (js/estudos-regras.js), com as novas desde a última
  // visita a "Meus estudos".
  async function desenharEstudos() {
    const dados = radar.dados();
    if (!dados) return setTimeout(desenharEstudos, 500);
    let estudos = [], perfil = null;
    try {
      await new Promise(ok => { const s = document.createElement("script"); s.src = "js/estudos-regras.js"; s.onload = s.onerror = ok; document.head.append(s); });
      [estudos, perfil] = await Promise.all([FB.listarEstudos(u.uid), FB.lerPerfil(u.uid)]);
    } catch (e) { return; }
    const E = window.RADAR_ESTUDOS, secao = $("para-estudos");
    if (!E || !secao || !estudos.length) return;  // index antigo (antes da próxima coleta) não tem a seção
    const nomes = { ...dados.areas, geral: "Geral" }, linhas = (perfil && perfil.linhas) || [];
    const itens = estudos.map(e => {
      const c = E.combinar(dados.itens, e, linhas, nomes), novas = c.filter(x => E.nova(x.item, e)).length;
      return c.length ? { e, c, novas } : null;
    }).filter(Boolean).sort((a, b) => b.novas - a.novas || b.c[0].pontos - a.c[0].pontos).slice(0, 5);
    if (!itens.length) return;
    secao.replaceChildren(RC.el("h2", { id: "titulo-estudos", html: RC.I.livro }, "Para os seus estudos"),
      RC.el("ul", { class: "lista-acompanhando" }, ...itens.map(({ e, c, novas }) => RC.el("li", {},
        RC.el("div", {}, RC.el("a", { href: "estudos.html#estudo-" + e.id, texto: e.titulo }),
          novas ? RC.el("span", {}, " ", RC.el("span", { class: "selo-mudou", texto: novas === 1 ? "1 nova" : novas + " novas" })) : null,
          RC.el("div", { class: "areas", texto: c.slice(0, 2).map(x => x.item.titulo).join(" · ") + (c.length > 2 ? " · …" : "") })),
        RC.el("span", { class: "contagem longe", texto: c.length + (c.length === 1 ? " oportunidade" : " oportunidades") })))));
    secao.hidden = false;
  }

  // Seção "Acompanhando" no topo da lista
  const secao = $("acompanhando");
  async function desenharAcompanhando() {
    const dados = radar.dados();
    if (!dados) return setTimeout(desenharAcompanhando, 500);  // dados ainda carregando
    const { ul, total } = listaAcompanhando(u.uid, dados.itens, [...favoritos.values()],
      async () => { await carregarFavoritos().catch(() => {}); desenharAcompanhando(); radar.redesenhar(); },
      t => aviso(t, false));
    secao.replaceChildren(RC.el("h2", { id: "titulo-acompanhando", html: RC.I.olhoAberto }, "Acompanhando"), ul);
    secao.hidden = total === 0;
  }

  // Filtro "Meus favoritos"
  const caixa = $("so-favoritos");
  const rotulo = () => { $("so-favoritos-rotulo").textContent = "Só os meus favoritos (" + favoritos.size + ")"; caixa.dataset.total = favoritos.size; };
  $("campo-favoritos").hidden = false; rotulo();
  if (new URLSearchParams(location.search).get("favoritos") === "1") {
    caixa.checked = true;
    document.querySelector(".abas a[aria-current]")?.removeAttribute("aria-current");
    $("aba-salvos")?.setAttribute("aria-current", "page");
  }
  caixa.addEventListener("change", () => radar.redesenhar());
  radar.ganchos.filtro.push(i => !caixa.checked || favoritos.has(i.id));

  // Estrela em cada cartão (acima do link que cobre o cartão)
  radar.ganchos.cartao.push((li, i) => {
    if (!i.id) return;
    const marcado = favoritos.has(i.id);
    const b = RC.el("button", { type: "button", class: "estrela", "aria-pressed": String(marcado),
      "aria-label": (marcado ? "Remover dos favoritos: " : "Salvar nos favoritos: ") + i.titulo, html: RC.I.estrela },
      marcado ? "Salvo" : "Salvar");
    b.addEventListener("click", ev => {
      ev.preventDefault();
      RC.ocupado(b, async () => {
        const tinha = favoritos.has(i.id);
        try { if (tinha) await FB.desfavoritar(u.uid, i.id); else await FB.favoritar(u.uid, i.id); }
        catch (e) { return aviso(FB.traduzErro(e), false); }
        await carregarFavoritos().catch(() => {});
        rotulo(); radar.redesenhar(); desenharAcompanhando();
        document.querySelector(`.cartao[data-id="${CSS.escape(i.id)}"] .estrela`)?.focus();
      });
    });
    // No fim do bloco de texto, numa linha própria: no celular não se mistura com as etiquetas.
    (li.querySelector(".info .areas") || li.querySelector(".etq")).after(b);
    if (marcado && RC.mudouDesde(i, favoritos.get(i.id))) b.after(seloMudou());
  });

  // Preferências da conta → filtros (só quando mudam, para não desfazer ajustes do dia a dia).
  if (perfil) {
    if (perfil.termos_versao !== FB.VERSAO_TERMOS) {
      aviso("Atualizamos os termos.", false, RC.el("a", { href: "conta.html?aba=privacidade&aceitar=1", texto: "Revise e aceite" }));
    }
    // O sufixo reaplica o perfil uma vez quando a lista de áreas muda (dez/2026: 49
    // áreas CAPES), para as áreas novas não entrarem marcadas para quem já escolheu as suas.
    const marca = (perfil.atualizado_em && perfil.atualizado_em.toMillis ? String(perfil.atualizado_em.toMillis()) : "") + "|areas-capes";
    let aplicado = null;
    try { aplicado = localStorage.getItem("radar-perfil-aplicado"); } catch (e) { /* ok */ }
    const temUf = typeof perfil.uf === "string";
    // Link com seleção pronta: vale nesta visita; o perfil é aplicado numa próxima.
    if (!(radar.emSelecao && radar.emSelecao()) && (perfil.areas.length || perfil.tipos.length || (perfil.alcances || []).length || (perfil.idiomas || []).length || temUf)
        && aplicado !== marca) {
      const uf = perfil.uf === "nao-informado" ? "" : (perfil.uf || undefined);
      const aplicar = () => radar.aplicarInteresses(perfil.areas, perfil.tipos, perfil.alcances || [], perfil.idiomas || [], uf,
                                                    publicosDoPerfil(perfil));
      if (aplicar() === false) setTimeout(aplicar, 800);  // dados ainda carregando
      try { localStorage.setItem("radar-perfil-aplicado", marca); } catch (e) { /* ok */ }
      aviso("Filtros ajustados às suas preferências.", true, RC.el("a", { href: "personalizar.html", texto: "Mudar preferências" }));
    }
  } else {
    aviso("Falta aceitar os termos para usar sua conta.", false, RC.el("a", { href: "conta.html?aba=privacidade&aceitar=1", texto: "Concluir" }));
  }
  radar.redesenhar();
  desenharAcompanhando();
  desenharGrupos();
  desenharEstudos();
}

// "Para quem" pelo que a pessoa é (vazio = não mexe no filtro). Só estudantes
// ganham o recorte (graduação não vê, por exemplo, bolsas de produtividade);
// docentes e pesquisadores veem tudo, porque também divulgam para as turmas.
const PUBLICO_DO_VINCULO = { "estudante-graduacao": ["graduacao", "iniciacao-cientifica", "extensao"],
  "estudante-medio-tecnico": ["graduacao", "iniciacao-cientifica", "extensao"],
  "estudante-pos": ["mestrado", "doutorado"] };
function publicosDoPerfil(perfil) {
  const vinculos = RC.vinculosDoPerfil(perfil);
  if (vinculos.some(v => !PUBLICO_DO_VINCULO[v])) return [];  // "outro", "comunidade" etc.: vê tudo
  return [...new Set(vinculos.flatMap(v => PUBLICO_DO_VINCULO[v]))];
}

function aviso(texto, ok = true, link) {
  const p = $("aviso-conta");
  p.className = "msg" + (ok ? " ok" : "");
  p.replaceChildren(texto, link ? " " : "", link || "");
  p.hidden = false;
}

if (FB.configurado && radar) principal();
