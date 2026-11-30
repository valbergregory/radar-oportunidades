// grupos.html — grupos de pesquisa e de extensão da pessoa (privados) e as
// oportunidades que combinam com cada um (js/grupos-regras.js), com o selo
// "Nova" para o que chegou desde a última visita e a agenda (.ics) do grupo.
import * as FB from "./firebase.js";
const RC = window.RC, G = window.RADAR_GRUPOS, el = RC.el, $ = id => document.getElementById(id);
const PADRAO_ALERTAS = ["fomento-evento", "submissao", "chamada-artigos", "eventos"];

async function principal() {
  const u = await FB.exigirLogin();
  if (!u) return;
  await FB.montarTopo();
  const painel = $("painel");
  let p, grupos = [], dados = { itens: [], areas: {} };
  try {
    [p, grupos, dados] = await Promise.all([FB.lerPerfil(u.uid), FB.listarGrupos(u.uid), RC.dados().catch(() => dados)]);
  } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
  if (!p || p.termos_versao !== FB.VERSAO_TERMOS) return location.replace("conta.html?aba=privacidade&aceitar=1");
  const nomesAreas = { ...dados.areas, geral: "Geral (todas as áreas)" };

  function lista(msg, ok) {
    const partes = [];
    const novo = el("button", { type: "button", class: "botao botao-primario", texto: "Cadastrar um grupo" });
    novo.addEventListener("click", () => formulario());
    if (!grupos.length) {
      partes.push(el("p", { texto: "Você ainda não cadastrou nenhum grupo. Cadastre os grupos de pesquisa, projetos ou programas de extensão de que participa, com as áreas e palavras-chave das linhas de trabalho." }), novo);
    } else {
      partes.push(el("div", { class: "acoes" }, novo),
        ...grupos.sort((a, b) => a.nome.localeCompare(b.nome)).map(cartao));
    }
    partes.push(el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto:
      "Os alertas aparecem aqui e na página inicial, quando você abre o Radar. Seus grupos ficam só na sua conta: ninguém mais vê." })));
    painel.replaceChildren(el("div", { class: "form" }, ...partes));
    if (msg) RC.mensagem(painel, msg, ok);
    // A visita conta a partir de agora (o selo "Nova" já foi calculado acima).
    for (const g of grupos) FB.marcarGrupoVisto(u.uid, g.id).catch(() => {});
  }

  function cartao(g) {
    const combinadas = G.combinar(dados.itens, g, nomesAreas);
    const novas = combinadas.filter(x => G.nova(x.item, g));
    const agenda = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.calendario + "Agenda do grupo (.ics)",
                                  disabled: !combinadas.some(x => x.item.prazo) });
    agenda.addEventListener("click", () => RC.baixarIcs(combinadas.map(x => x.item), "agenda-" + g.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) + ".ics"));
    const comPrazo = combinadas.filter(x => RC.diasAte(x.item.prazo) !== null && RC.diasAte(x.item.prazo) >= 0).length;
    const dicaAgenda = combinadas.length && comPrazo < combinadas.length
      ? el("p", { class: "areas", texto: `A agenda leva só as oportunidades com prazo informado (${comPrazo} de ${combinadas.length}).` }) : null;
    const editar = el("button", { type: "button", class: "link-botao", texto: "Editar" });
    editar.addEventListener("click", () => formulario(g));
    const apagar = el("button", { type: "button", class: "link-botao perigo-texto", texto: "Apagar" });
    apagar.addEventListener("click", async () => {
      if (!await RC.confirmar(`Apagar o grupo “${g.nome}” da sua conta? Os alertas dele deixam de aparecer.`, "Apagar grupo")) return apagar.focus();
      RC.ocupado(apagar, async () => {
        try { await FB.apagarGrupo(u.uid, g.id); } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
        grupos = grupos.filter(x => x.id !== g.id); lista("Grupo apagado.", true);
      });
    });
    const itens = combinadas.map(({ item: i, alerta, por }) => {
      const dias = RC.diasAte(i.prazo);
      // Sem prazo conhecido não há o que pôr na agenda.
      const b = dias === null || dias < 0 ? el("span") : el("button", { type: "button", class: "link-botao", texto: "Adicionar à agenda" });
      b.addEventListener("click", () => RC.baixarIcs(i));
      return el("li", {},
        el("div", {},
          el("a", { href: "oportunidade.html?id=" + encodeURIComponent(i.id), texto: i.titulo }),
          G.nova(i, g) ? el("span", {}, " ", el("span", { class: "selo-mudou", texto: "Nova" })) : null,
          el("div", { class: "areas", texto: `${i.fonte} · ${RC.contagem(i.prazo)} · ${G.ALERTAS[alerta].rotulo} (${por})` })),
        b);
    });
    return el("section", { class: "grupo", id: "grupo-" + g.id, "aria-labelledby": "titulo-" + g.id },
      el("div", { class: "ideia-topo" },
        el("h2", { id: "titulo-" + g.id, texto: g.nome }),
        el("div", { class: "chips" },
          el("span", { class: "etq", texto: G.TIPOS[g.tipo] || g.tipo }),
          el("span", { class: "etq", texto: G.PAPEIS[g.papel] || g.papel }),
          g.instituicao ? el("span", { class: "etq", texto: g.instituicao }) : null)),
      g.link && /^https:\/\//i.test(g.link) ? el("p", { class: "areas" }, el("a", { href: g.link, target: "_blank", rel: "noopener noreferrer", texto: "Página do grupo" })) : null,
      el("p", { class: "areas", texto: "Alertas: " + (g.alertas || []).map(a => G.ALERTAS[a] ? G.ALERTAS[a].rotulo : a).join(", ")
        + ((g.palavras || []).length ? ". Palavras-chave: " + g.palavras.join(", ") : "")
        + ((g.areas || []).length ? ". Áreas: " + g.areas.map(a => nomesAreas[a] || a).join(", ") : "") + "." }),
      el("p", { class: "contagem-grupo", "aria-live": "polite" },
        el("strong", { texto: combinadas.length ? `${combinadas.length} oportunidade(s) para o grupo` : "Nenhuma oportunidade agora" }),
        novas.length ? ` · ${novas.length} nova(s) desde a última visita` : ""),
      combinadas.length ? el("ul", { class: "lista-acompanhando" }, ...itens)
        : el("p", { class: "areas", texto: "Quando aparecer algo dos tipos e áreas escolhidos, ele surge aqui e na página inicial. Mais palavras-chave e áreas aumentam as chances." }),
      el("div", { class: "acoes" }, agenda, editar, apagar), dicaAgenda);
  }

  function formulario(g = null) {
    const opc = t => el("span", {}, t + " ", el("span", { class: "opcional", texto: "Opcional" }));
    const obr = t => el("span", {}, t + " ", el("span", { class: "obrigatorio", "aria-hidden": "true", texto: "*" }));
    const sel = (nome, opcoes, valor) => el("select", { name: nome, id: "grupo-" + nome },
      ...Object.entries(opcoes).map(([v, r]) => el("option", { value: v, texto: r, selected: v === valor })));
    const nome = el("input", { name: "nome", id: "grupo-nome", required: true, minlength: "3", maxlength: "150", value: g ? g.nome : "",
                               placeholder: "Ex.: Grupo de Estudos em Pesca Artesanal" });
    const link = el("input", { name: "link", id: "grupo-link", type: "url", maxlength: "300", pattern: "https://.+", "data-dica": "Use um endereço que comece com https:// (sites http:// não são aceitos).", value: g && g.link ? g.link : "",
                               placeholder: "https://dgp.cnpq.br/dgp/espelhogrupo/…", "aria-describedby": "dica-link" });
    const palavras = el("input", { name: "palavras", id: "grupo-palavras", maxlength: "600", value: g ? (g.palavras || []).join(", ") : "",
                                   placeholder: "Ex.: pesca artesanal, aquicultura, economia solidária", "aria-describedby": "dica-palavras" });
    const salvar = el("button", { type: "submit", class: "botao botao-primario", texto: g ? "Salvar grupo" : "Cadastrar grupo" });
    const cancelar = el("button", { type: "button", class: "botao botao-secundario", texto: "Cancelar" });
    cancelar.addEventListener("click", () => lista());
    const alertas = RC.grupoPilulas("O que você quer receber para este grupo", "alerta",
      Object.fromEntries(Object.entries(G.ALERTAS).map(([k, a]) => [k, a.rotulo])), g ? g.alertas : PADRAO_ALERTAS, "checkbox", RC.I.sino,
      "Eventos que recebem trabalhos e chamadas de artigos ajudam a publicar; fomento para eventos ajuda a organizar e participar.");
    const form = el("form", { class: "form", id: "form-grupo" },
      el("h2", { texto: g ? "Editar grupo" : "Cadastrar grupo" }),
      el("label", { class: "campo" }, obr("Nome do grupo, projeto ou programa"), nome),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, "Tipo", sel("tipo", G.TIPOS, g ? g.tipo : "pesquisa")),
        el("label", { class: "campo" }, "Seu papel no grupo", sel("papel", G.PAPEIS, g ? g.papel : "estudante"))),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, opc("Instituição"), el("input", { name: "instituicao", maxlength: "120", value: g && g.instituicao ? g.instituicao : "" })),
        el("label", { class: "campo" }, opc("Página do grupo"), link,
           el("span", { class: "areas", id: "dica-link", texto: "Ex.: espelho no Diretório de Grupos do CNPq ou site do projeto (https://)." }))),
      RC.grupoPilulas("Áreas do grupo", "area", dados.areas, g ? g.areas : [], "checkbox", RC.I.camadas, "Oportunidades dessas áreas entram para o grupo."),
      el("label", { class: "campo" }, opc("Palavras-chave das linhas de pesquisa ou de extensão"), palavras,
         el("span", { class: "areas", id: "dica-palavras", texto: "Separe por vírgulas (até 15). Uma oportunidade com uma delas no título entra para o grupo, de qualquer área." })),
      alertas,
      el("div", { class: "acoes" }, salvar, cancelar));
    const caixas = [...alertas.querySelectorAll("input")];
    const conferir = () => caixas[0].setCustomValidity(caixas.some(c => c.checked) ? "" : "Escolha ao menos um tipo de alerta.");
    alertas.addEventListener("change", conferir); conferir();
    palavras.addEventListener("input", () => {
      const l = palavras.value.split(",").map(t => t.trim()).filter(Boolean);
      palavras.setCustomValidity(l.length > 15 ? "Use no máximo 15 palavras-chave." : l.some(t => t.length > 40) ? "Cada palavra-chave pode ter até 40 caracteres." : "");
    });
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!form.reportValidity()) return;
      const d = new FormData(form), t = n => (d.get(n) || "").toString().trim();
      const campos = { nome: t("nome"), tipo: t("tipo"), papel: t("papel"), instituicao: t("instituicao") || null, link: t("link") || null,
        areas: RC.marcados(form, "area"), alertas: RC.marcados(form, "alerta"),
        palavras: [...new Set(t("palavras").split(",").map(x => x.trim().replace(/\s+/g, " ")).filter(Boolean))] };
      RC.ocupado(salvar, async () => {
        try { await FB.salvarGrupo(u.uid, g && g.id, campos); grupos = await FB.listarGrupos(u.uid); }
        catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
        RC.preferenciasMudaram();
        lista(g ? "Grupo atualizado." : "Grupo cadastrado. Veja abaixo o que já combina com ele.", true);
      });
    });
    painel.replaceChildren(form);
    nome.focus();
  }

  if (new URLSearchParams(location.search).get("novo") === "1") formulario(); else lista();
}

if (!FB.configurado) RC.indisponivel($("conteudo"));
else principal();
