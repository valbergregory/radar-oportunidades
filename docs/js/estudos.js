// estudos.html — trabalhos da pessoa (privados): em desenvolvimento, concluídos,
// apresentados ou publicados, orientações e bancas. Importa do ORCID, do Lattes
// (XML) e do arquivo do trabalho; mostra os eventos e chamadas que combinam com
// cada um (js/estudos-regras.js) e ideias de como adaptar.
import * as FB from "./firebase.js";
const RC = window.RC, E = window.RADAR_ESTUDOS, IMP = window.RADAR_IMPORTAR, el = RC.el, $ = id => document.getElementById(id);
const MAX_IMPORTAR = 300;

async function principal() {
  const u = await FB.exigirLogin();
  if (!u) return;
  await FB.montarTopo();
  const painel = $("painel");
  let p, estudos = [], grupos = [], dados = { itens: [], areas: {} };
  try {
    [p, estudos, grupos, dados] = await Promise.all([FB.lerPerfil(u.uid), FB.listarEstudos(u.uid), FB.listarGrupos(u.uid).catch(() => []),
                                                    RC.dados().catch(() => dados)]);
  } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
  if (!p || p.termos_versao !== FB.VERSAO_TERMOS) return location.replace("conta.html?aba=privacidade&aceitar=1");
  const nomesAreas = { ...dados.areas, geral: "Geral (todas as áreas)" };
  const termos = dados.areas_termos || {};
  const sugerirAreas = texto => RC.areasDoTexto(texto, termos).slice(0, 6);
  const comLeitura = (dados.itens || []).some(i => i.leitura);
  const recarregar = async () => { estudos = await FB.listarEstudos(u.uid); };

  // ------------------------------------------------------------- lista
  function lista(msg, ok) {
    const partes = [blocoLinhas(), blocoAdicionar()];
    if (estudos.length) partes.push(blocoAreas());
    if (!estudos.length) {
      partes.push(el("p", { texto: "Você ainda não cadastrou nenhum estudo. Comece pelo Lattes ou pelo ORCID para trazer tudo de uma vez, ou escreva à mão." }));
    }
    for (const s of E.SECOES) {
      const doGrupo = estudos.filter(s.serve).sort((a, b) => (b.ano || 0) - (a.ano || 0) || a.titulo.localeCompare(b.titulo));
      if (!doGrupo.length) continue;
      partes.push(el("section", { class: "secao-estudos", "aria-labelledby": "sec-" + s.id },
        el("h2", { id: "sec-" + s.id, texto: `${s.titulo} (${doGrupo.length})` }),
        s.id === "bancas" ? el("p", { class: "areas", texto: "Bancas não geram alertas. Elas ajudam o Radar a conhecer as suas áreas." }) : null,
        ...doGrupo.map(cartao)));
    }
    if (estudos.length && !comLeitura) {
      partes.push(el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto:
        "A leitura das regras de submissão dos editais (eixos, modalidades e trabalho inédito) entra na próxima coleta do Radar. Até lá, as ideias usam só o título e as áreas." })));
    }
    partes.push(el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto:
      "Seus estudos ficam só na sua conta e ninguém mais vê. Arquivos e currículos são lidos no seu navegador, sem envio para servidor. Nomes de orientandos e de membros de banca não são guardados." })));
    painel.replaceChildren(el("div", { class: "form" }, ...partes));
    if (msg) RC.mensagem(painel, msg, ok);
    const vistos = estudos.filter(e => e.alertas !== false && e.papel !== "banca").map(e => e.id);
    if (vistos.length) FB.marcarEstudosVistos(u.uid, vistos).catch(() => {});
  }

  function blocoLinhas() {
    const campo = el("input", { id: "linhas", maxlength: "600", value: (p.linhas || []).join(", "),
                                placeholder: "Ex.: pesca artesanal, economia solidária", "aria-describedby": "dica-linhas" });
    const salvar = el("button", { type: "button", class: "botao botao-secundario", texto: "Salvar linhas" });
    salvar.addEventListener("click", () => {
      const l = [...new Set(campo.value.split(",").map(t => t.trim().replace(/\s+/g, " ")).filter(Boolean))];
      if (l.length > 10 || l.some(t => t.length > 60)) return RC.mensagem(painel, "Use até 10 linhas, com até 60 caracteres cada.");
      RC.ocupado(salvar, async () => {
        try { await FB.alterarPerfil(u.uid, { linhas: l }, p); p = { ...p, linhas: l }; }
        catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
        lista("Linhas de pesquisa salvas.", true);
      });
    });
    return el("div", { class: "bloco-linhas" },
      el("label", { class: "campo", for: "linhas" }, "Linhas de pesquisa ", el("span", { class: "opcional", texto: "Opcional" })),
      el("div", { class: "linha-campo" }, campo, salvar),
      el("span", { class: "areas", id: "dica-linhas", texto: "Separe por vírgulas. Elas valem para todos os estudos na hora de procurar eventos." }),
      grupos.length ? el("p", { class: "areas" }, "Os grupos de pesquisa ficam em ", el("a", { href: "grupos.html", texto: "Meus grupos" }), ".") : null);
  }

  function blocoAdicionar() {
    const manual = el("button", { type: "button", class: "botao botao-primario", texto: "Escrever à mão" });
    manual.addEventListener("click", () => formulario());
    const arquivo = el("input", { type: "file", id: "arquivo-trabalho", accept: ".pdf,.docx,.txt,.md,application/pdf", class: "sr-only" });
    const rotArquivo = el("label", { for: "arquivo-trabalho", class: "botao botao-secundario", texto: "Ler arquivo do trabalho" });
    arquivo.addEventListener("change", async () => {
      const f = arquivo.files[0];
      if (!f) return;
      RC.mensagem(painel, "Lendo o arquivo…", true);
      try {
        const lido = await IMP.deArquivo(f);
        formulario(null, { ...lido, origem: "arquivo", situacao: "concluido", tipo: "artigo", papel: "autor" });
        RC.mensagem(painel, "Confira o que o Radar leu do arquivo e complete o que faltar. O arquivo não foi enviado para lugar nenhum.", true);
      } catch (e) { RC.mensagem(painel, e.message); }
      arquivo.value = "";
    });
    const lattes = el("input", { type: "file", id: "arquivo-lattes", accept: ".zip,.xml", class: "sr-only" });
    const rotLattes = el("label", { for: "arquivo-lattes", class: "botao botao-secundario", texto: "Importar do Lattes (XML)" });
    lattes.addEventListener("change", async () => {
      const f = lattes.files[0];
      if (!f) return;
      try { escolherImportados(await IMP.deLattes(f), "Lattes"); } catch (e) { RC.mensagem(painel, e.message); }
      lattes.value = "";
    });
    const orcid = el("button", { type: "button", class: "botao botao-secundario", texto: "Importar do ORCID", disabled: !p.orcid });
    orcid.addEventListener("click", () => RC.ocupado(orcid, async () => {
      try { escolherImportados(await IMP.deOrcid(p.orcid), "ORCID"); } catch (e) { RC.mensagem(painel, e.message); }
    }));
    return el("div", { class: "bloco-adicionar" },
      el("h2", { texto: "Adicionar estudos" }),
      el("div", { class: "acoes" }, manual, arquivo, rotArquivo, lattes, rotLattes, orcid),
      el("details", { class: "ajuda-importar" }, el("summary", { texto: "Como importar" }),
        el("ul", {},
          el("li", { texto: "No Lattes, use a opção de baixar o currículo em XML e escolha aqui o arquivo .zip (ou o .xml de dentro dele). Entram artigos, trabalhos em eventos, capítulos, livros, projetos, orientações e bancas." }),
          el("li", {}, "No ORCID, o Radar usa o número salvo no seu ", el("a", { href: "conta.html?aba=perfil", texto: "perfil" }),
             p.orcid ? ` (${p.orcid}). Entram as produções públicas do registro.` : ". Cadastre o ORCID lá para liberar este botão."),
          el("li", { texto: "No arquivo do trabalho (PDF com texto, DOCX ou TXT), o Radar procura título, resumo e palavras-chave e sugere as áreas." }),
          el("li", { texto: "Páginas de sistemas acadêmicos que exigem login (como o perfil no sistema da sua instituição) não podem ser lidas pelo Radar. Use o Lattes, que costuma reunir a mesma produção." }))));
  }

  function blocoAreas() {
    const pot = E.areasPotenciais(estudos, termos, RC.areasDoTexto).filter(x => nomesAreas[x.area] && x.area !== "geral").slice(0, 8);
    if (!pot.length) return null;
    const faltam = pot.map(x => x.area).filter(a => !(p.areas || []).includes(a));
    const juntar = el("button", { type: "button", class: "botao botao-secundario", texto: "Adicionar às minhas áreas de interesse", disabled: !faltam.length });
    juntar.addEventListener("click", () => RC.ocupado(juntar, async () => {
      const novas = [...new Set([...(p.areas || []), ...faltam])].slice(0, 20);
      try { await FB.alterarPerfil(u.uid, { areas: novas }, p); p = { ...p, areas: novas }; RC.preferenciasMudaram(); }
      catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
      lista(novas.length === 20 ? "Áreas adicionadas até o limite de 20." : "Áreas adicionadas aos seus interesses.", true);
    }));
    return el("section", { class: "areas-potenciais", "aria-labelledby": "titulo-potenciais" },
      el("h2", { id: "titulo-potenciais", texto: "Áreas potenciais pelo seu histórico" }),
      el("div", { class: "chips" }, ...pot.map(x => el("span", { class: "etq" + ((p.areas || []).includes(x.area) ? " etq-ok" : ""),
        texto: `${nomesAreas[x.area]} · ${x.n}` }))),
      el("p", { class: "areas", texto: faltam.length ? "O número é a quantidade de estudos, orientações e bancas de cada área." : "Todas já estão nas suas áreas de interesse." }),
      faltam.length ? el("div", { class: "acoes" }, juntar) : null);
  }

  function cartao(e) {
    const combinadas = E.combinar(dados.itens || [], e, p.linhas || [], nomesAreas);
    const novas = combinadas.filter(x => E.nova(x.item, e)).length;
    const editar = el("button", { type: "button", class: "link-botao", texto: "Editar" });
    editar.addEventListener("click", () => formulario(e));
    const apagar = el("button", { type: "button", class: "link-botao perigo-texto", texto: "Apagar" });
    apagar.addEventListener("click", async () => {
      if (!await RC.confirmar(`Apagar “${e.titulo}” da sua lista?`, "Apagar")) return apagar.focus();
      RC.ocupado(apagar, async () => {
        try { await FB.apagarEstudo(u.uid, e.id); } catch (x) { return RC.mensagem(painel, FB.traduzErro(x)); }
        estudos = estudos.filter(x => x.id !== e.id); lista("Estudo apagado.", true);
      });
    });
    const itens = combinadas.slice(0, 6).map(({ item: i, por, ideias }) => {
      const ia = el("button", { type: "button", class: "link-botao", texto: "Pedir ideias a uma IA" });
      ia.addEventListener("click", async () => {
        const texto = E.pedidoIA(e, i);
        try { await navigator.clipboard.writeText(texto); RC.mensagem(painel, "Pedido copiado. Cole no assistente de IA que você usa. O texto só sai daqui se você colar.", true); }
        catch (x) { RC.mensagem(painel, "Não foi possível copiar. Selecione o texto em “Ver pedido” e copie à mão."); }
      });
      return el("li", { class: "match-estudo" },
        el("div", {},
          el("a", { href: "oportunidade.html?id=" + encodeURIComponent(i.id), texto: i.titulo }),
          E.nova(i, e) ? el("span", {}, " ", el("span", { class: "selo-mudou", texto: "Nova" })) : null,
          el("div", { class: "areas", texto: `${i.fonte} · ${RC.contagem(i.prazo)} · por ${por.join(", ")}` }),
          ideias.length ? el("details", { class: "ideias" }, el("summary", { texto: "Ideias para adaptar" }),
            el("ul", {}, ...ideias.map(t => el("li", { texto: t })))) : null,
          el("details", { class: "ideias" }, el("summary", { texto: "Ver pedido para IA" }), el("pre", { class: "pedido-ia", texto: E.pedidoIA(e, i) }))),
        ia);
    });
    const info = [E.TIPOS[e.tipo], E.PAPEIS[e.papel], e.ano, e.idioma ? E.IDIOMAS[e.idioma] : null].filter(Boolean);
    return el("article", { class: "grupo estudo", id: "estudo-" + e.id, "aria-labelledby": "titulo-" + e.id },
      el("div", { class: "ideia-topo" },
        el("h3", { id: "titulo-" + e.id, texto: e.titulo }),
        el("div", { class: "chips" }, ...info.map(t => el("span", { class: "etq", texto: String(t) })),
          e.alertas === false && e.papel !== "banca" ? el("span", { class: "etq", texto: "Sem alertas" }) : null)),
      e.onde ? el("p", { class: "areas", texto: (e.situacao === "publicado" ? "Publicado em " : e.situacao === "apresentado" ? "Apresentado em " : "") + e.onde }) : null,
      (e.areas || []).length ? el("p", { class: "areas", texto: "Áreas: " + e.areas.map(a => nomesAreas[a] || a).join(", ") }) : null,
      e.papel === "banca" || e.alertas === false ? null : el("p", { class: "contagem-grupo", "aria-live": "polite" },
        el("strong", { texto: combinadas.length ? `${combinadas.length} oportunidade(s) para este trabalho` : "Nenhum evento ou chamada agora" }),
        novas ? ` · ${novas} nova(s) desde a última visita` : ""),
      itens.length ? el("ul", { class: "lista-acompanhando" }, ...itens) : null,
      combinadas.length > 6 ? el("p", { class: "areas", texto: `E mais ${combinadas.length - 6}. Acrescente palavras-chave para afinar a lista.` }) : null,
      el("div", { class: "acoes" }, editar, apagar));
  }

  // ------------------------------------------------------------- importação
  function escolherImportados(lidos, origem) {
    const chave = t => E.norm(t).replace(/[^a-z0-9]+/g, " ").trim();
    const ja = new Set(estudos.map(e => e.papel + "|" + chave(e.titulo)));
    const novos = lidos.filter(e => !ja.has(e.papel + "|" + chave(e.titulo)));
    if (!novos.length) return RC.mensagem(painel, lidos.length ? `Tudo o que veio do ${origem} já está na sua lista.` : `Nada encontrado no ${origem}.`);
    const desde = new Date().getFullYear() - 6;
    const linhas = novos.map((e, n) => el("label", { class: "item-importar" },
      el("input", { type: "checkbox", name: "importar", value: String(n), checked: !e.ano || e.ano >= desde }),
      el("span", {}, el("strong", { texto: e.titulo }),
        el("span", { class: "areas", texto: " " + [E.TIPOS[e.tipo], E.PAPEIS[e.papel], E.SITUACOES[e.situacao], e.ano].filter(Boolean).join(" · ") }))));
    const salvar = el("button", { type: "submit", class: "botao botao-primario", texto: "Salvar os marcados" });
    const cancelar = el("button", { type: "button", class: "botao botao-secundario", texto: "Cancelar" });
    cancelar.addEventListener("click", () => lista());
    const todos = el("button", { type: "button", class: "link-botao", texto: "Marcar todos" });
    const nenhum = el("button", { type: "button", class: "link-botao", texto: "Desmarcar todos" });
    const form = el("form", { class: "form", id: "form-importar" },
      el("h2", { texto: `Importar do ${origem}` }),
      el("p", { texto: `${novos.length} trabalho(s) novo(s). Já vêm marcados os dos últimos 6 anos e os sem ano. As áreas são sugeridas pelo texto e podem ser trocadas depois.` }),
      el("div", { class: "acoes" }, todos, nenhum),
      el("div", { class: "lista-importar" }, ...linhas),
      el("div", { class: "acoes" }, salvar, cancelar));
    const caixas = () => [...form.querySelectorAll("input[name=importar]")];
    todos.addEventListener("click", () => caixas().forEach(c => { c.checked = true; }));
    nenhum.addEventListener("click", () => caixas().forEach(c => { c.checked = false; }));
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      const escolhidos = caixas().filter(c => c.checked).map(c => novos[+c.value]);
      if (!escolhidos.length) return RC.mensagem(painel, "Marque ao menos um trabalho.");
      if (escolhidos.length > MAX_IMPORTAR) return RC.mensagem(painel, `Marque no máximo ${MAX_IMPORTAR} de cada vez.`);
      const prontos = escolhidos.map(e => ({ ...e, areas: sugerirAreas([e.titulo, e.resumo, e.palavras.join(" ")].join(" ")),
                                             alertas: e.papel !== "banca", grupo: null }));
      RC.ocupado(salvar, async () => {
        try { await FB.salvarEstudosEmLote(u.uid, prontos); await recarregar(); }
        catch (x) { return RC.mensagem(painel, FB.traduzErro(x)); }
        lista(`${prontos.length} trabalho(s) importado(s) do ${origem}.`, true);
      });
    });
    painel.replaceChildren(form);
    form.querySelector("h2").setAttribute("tabindex", "-1");
    form.querySelector("h2").focus();
  }

  // ------------------------------------------------------------- formulário
  function formulario(e = null, pre = {}) {
    const v = { situacao: "em-desenvolvimento", papel: "autor", tipo: "artigo", idioma: "pt", alertas: true, palavras: [], areas: [], ...pre, ...(e || {}) };
    const opc = t => el("span", {}, t + " ", el("span", { class: "opcional", texto: "Opcional" }));
    const obr = t => el("span", {}, t + " ", el("span", { class: "obrigatorio", "aria-hidden": "true", texto: "*" }));
    const sel = (nome, opcoes, valor, vazio) => el("select", { name: nome, id: "estudo-" + nome },
      vazio ? el("option", { value: "", texto: vazio }) : null,
      ...Object.entries(opcoes).map(([k, r]) => el("option", { value: k, texto: r, selected: k === valor })));
    const titulo = el("input", { name: "titulo", id: "estudo-titulo", required: true, minlength: "3", maxlength: "300", value: v.titulo || "" });
    const resumo = el("textarea", { name: "resumo", id: "estudo-resumo", maxlength: "3000", rows: "5" });
    resumo.value = v.resumo || "";
    const palavras = el("input", { name: "palavras", id: "estudo-palavras", maxlength: "600", value: (v.palavras || []).join(", "),
                                   placeholder: "Ex.: pesca artesanal, renda, cooperativismo" });
    const ano = el("input", { name: "ano", id: "estudo-ano", type: "number", min: "1950", max: "2100", inputmode: "numeric", value: v.ano || "" });
    const areas = RC.grupoAreas("Áreas do trabalho", dados, v.areas || [], RC.I.camadas, "Usadas para achar eventos. O Radar sugere pelo texto.");
    const sugerir = el("button", { type: "button", class: "link-botao", texto: "Sugerir áreas pelo texto" });
    sugerir.addEventListener("click", () => {
      const achadas = sugerirAreas([titulo.value, resumo.value, palavras.value].join(" "));
      if (!achadas.length) return RC.mensagem(painel, "Nenhuma área reconhecida no texto. Marque à mão.");
      for (const a of achadas) { const c = areas.querySelector(`input[name=area][value="${a}"]`); if (c && !c.checked) c.click(); }
      RC.mensagem(painel, "Áreas sugeridas: " + achadas.map(a => nomesAreas[a] || a).join(", ") + ".", true);
    });
    const alertas = el("input", { type: "checkbox", class: "interruptor", name: "alertas", id: "estudo-alertas", role: "switch", checked: v.alertas !== false,
                                  "aria-checked": String(v.alertas !== false) });
    const salvar = el("button", { type: "submit", class: "botao botao-primario", texto: e ? "Salvar estudo" : "Adicionar estudo" });
    const cancelar = el("button", { type: "button", class: "botao botao-secundario", texto: "Cancelar" });
    cancelar.addEventListener("click", () => lista());
    const form = el("form", { class: "form", id: "form-estudo" },
      el("h2", { texto: e ? "Editar estudo" : "Novo estudo" }),
      el("label", { class: "campo" }, obr("Título do trabalho"), titulo),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, "Situação", sel("situacao", E.SITUACOES, v.situacao)),
        el("label", { class: "campo" }, "Seu papel", sel("papel", E.PAPEIS, v.papel))),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, "Tipo", sel("tipo", E.TIPOS, v.tipo)),
        el("label", { class: "campo" }, opc("Ano"), ano)),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, opc("Idioma"), sel("idioma", E.IDIOMAS, v.idioma, "Não informado")),
        el("label", { class: "campo" }, opc("Onde foi apresentado ou publicado"), el("input", { name: "onde", maxlength: "200", value: v.onde || "" }))),
      el("label", { class: "campo" }, opc("Resumo"), resumo),
      el("label", { class: "campo" }, opc("Palavras-chave"), palavras,
         el("span", { class: "areas", texto: "Separe por vírgulas (até 15). São o principal critério para achar eventos." })),
      areas, el("div", { class: "acoes" }, sugerir),
      grupos.length ? el("label", { class: "campo" }, opc("Grupo de pesquisa"),
        sel("grupo", Object.fromEntries(grupos.map(g => [g.id, g.nome])), v.grupo || "", "Nenhum")) : null,
      el("label", { class: "linha-interruptor" }, el("span", { html: RC.I.sino }),
         el("span", {}, el("strong", { texto: "Alertas para este trabalho" }), el("span", { class: "areas", texto: " Avisar quando houver eventos ou chamadas que combinam" })), alertas),
      el("div", { class: "acoes" }, salvar, cancelar));
    palavras.addEventListener("input", () => {
      const l = palavras.value.split(",").map(t => t.trim()).filter(Boolean);
      palavras.setCustomValidity(l.length > 15 ? "Use no máximo 15 palavras-chave." : l.some(t => t.length > 40) ? "Cada palavra-chave pode ter até 40 caracteres." : "");
    });
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!form.reportValidity()) return;
      const d = new FormData(form), t = n => (d.get(n) || "").toString().trim();
      const campos = { titulo: t("titulo"), situacao: t("situacao"), papel: t("papel"), tipo: t("tipo"),
        ano: t("ano") ? parseInt(t("ano"), 10) : null, idioma: t("idioma") || null, onde: t("onde") || null, resumo: t("resumo") || null,
        palavras: [...new Set(t("palavras").split(",").map(x => x.trim().replace(/\s+/g, " ")).filter(Boolean))],
        areas: RC.marcados(form, "area"), grupo: t("grupo") || null, alertas: alertas.checked,
        origem: e ? e.origem : (v.origem || "manual") };
      RC.ocupado(salvar, async () => {
        try { await FB.salvarEstudo(u.uid, e && e.id, campos); await recarregar(); }
        catch (x) { return RC.mensagem(painel, FB.traduzErro(x)); }
        lista(e ? "Estudo atualizado." : "Estudo adicionado. Veja abaixo o que já combina com ele.", true);
      });
    });
    painel.replaceChildren(form);
    titulo.focus();
  }

  if (new URLSearchParams(location.search).get("novo") === "1") formulario(); else lista();
}

if (!FB.configurado) RC.indisponivel($("conteudo"));
else principal();
