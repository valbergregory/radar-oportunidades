// conta.html?aba=perfil|interesses|acompanhando|notificacoes|sugestoes|privacidade|seguranca
import * as FB from "./firebase.js";
import { listaAcompanhando, seloMudou } from "./acompanhar.js";
const RC = window.RC, $ = id => document.getElementById(id), el = RC.el;

async function principal() {
  const u = await FB.exigirLogin();
  if (!u) return;
  const painel = $("painel"), params = new URLSearchParams(location.search);
  // Tudo o que a página vai precisar sai junto, em vez de uma consulta depois da
  // outra: perfil, topo, lista de oportunidades e (na aba Acompanhando) favoritos.
  const perfilPendente = FB.lerPerfil(u.uid);
  let favoritosPendente = params.get("aba") === "acompanhando" ? FB.listarFavoritos(u.uid) : null;
  if (favoritosPendente) favoritosPendente.catch(() => {});
  RC.dados().catch(() => {});
  await FB.montarTopo();
  let p;
  try { p = await perfilPendente; } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
  const semPerfil = !p, precisaAceitar = !p || p.termos_versao !== FB.VERSAO_TERMOS;

  const ABAS = [
    ["perfil", RC.I.pessoa, "Perfil", "Seus dados básicos"],
    ["interesses", RC.I.alvo, "Interesses", "Áreas, tipos, alcance e idioma"],
    ["acompanhando", RC.I.olhoAberto, "Acompanhando", "Prazos e mudanças dos salvos"],
    ["grupos", RC.I.pessoa, "Meus grupos", "Pesquisa e extensão: alertas", "grupos.html"],
    ["notificacoes", RC.I.sino, "Alertas", "Onde aparecem os avisos"],
    ["sugestoes", RC.I.megafone, "Minhas sugestões", "Respostas da equipe"],
    ["privacidade", RC.I.escudo, "Privacidade e dados", "Consentimentos e LGPD"],
    ["seguranca", RC.I.cadeado, "Segurança", "Senha e acesso"],
  ];
  let aba = params.get("aba");
  if (precisaAceitar) aba = "privacidade";
  if (aba === "grupos") return location.replace("grupos.html");  // página própria
  if (!ABAS.some(a => a[0] === aba)) aba = "perfil";
  $("abas-conta").replaceChildren(...ABAS.map(([id, icone, t, d, href]) =>
    el("a", { href: href || "conta.html?aba=" + id, html: icone, "aria-current": id === aba ? "page" : null },
       el("div", {}, t, el("span", { texto: d })))));
  document.title = ABAS.find(a => a[0] === aba)[2] + " · Minha conta · Radar de Oportunidades";

  const titulo = (icone, t, d) => el("div", { class: "secao-titulo" }, el("span", { class: "ico", html: icone }),
    el("div", {}, el("h2", { texto: t }), d ? el("p", { texto: d }) : null));
  const quando = ts => ts && ts.toDate ? ts.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
  const interruptor = (nome, marcado, icone, t, d) => el("label", { class: "linha-interruptor" }, el("span", { html: icone }),
    el("span", {}, el("strong", { texto: t }), el("span", { class: "desc", texto: d })),
    el("input", { type: "checkbox", class: "interruptor", role: "switch", name: nome, checked: marcado, "aria-checked": String(!!marcado) }));

  async function alterar(campos, ok, depois) {
    try { await FB.alterarPerfil(u.uid, campos, p); p = await FB.lerPerfil(u.uid); }
    catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
    if (depois) await depois();
    RC.mensagem(painel, ok, true);
  }

  // Pede a senha de novo (login recente) e repete a ação. Quem entrou só por
  // link pode receber um novo link e voltar para cá.
  function pedirSenha(acao, rotulo) {
    const senha = el("input", { type: "password", autocomplete: "current-password", required: true });
    const confirmar = el("button", { type: "submit", class: "botao botao-primario", texto: rotulo });
    const link = el("button", { type: "button", class: "link-botao", texto: "Entrei por link e não tenho senha: enviar novo link" });
    const f = el("form", { class: "alerta-laranja form" },
      el("strong", { texto: "Por segurança, confirme sua senha." }),
      el("label", { class: "campo" }, "Senha atual", el("span", { class: "senha" }, senha,
         el("button", { type: "button", class: "mostrar-senha", "aria-label": "Mostrar senha", "aria-pressed": "false", html: RC.I.olho }))),
      confirmar, link);
    f.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!f.reportValidity()) return;
      RC.ocupado(confirmar, async () => {
        try { await FB.reautenticar(senha.value); } catch (e) { return RC.mensagem(f, FB.traduzErro(e)); }
        f.remove();
        await acao();
      });
    });
    link.addEventListener("click", () => RC.ocupado(link, async () => {
      try {
        await FB.enviarLink(u.email, "conta.html?aba=" + aba);
        RC.mensagem(f, "Enviamos um link para " + u.email + ". Abra-o neste aparelho e repita a ação.", true);
      } catch (e) { RC.mensagem(f, FB.traduzErro(e)); }
    }));
    return f;
  }

  // ---------------------------------------------------------------- abas
  function abaPerfil() {
    const uf = el("select", { name: "uf", required: true }, el("option", { value: "", texto: "Selecione" }),
      ...RC.UFS.map(v => el("option", { value: v, texto: v, selected: p.uf === v })),
      el("option", { value: "nao-informado", texto: "Prefiro não informar", selected: p.uf === "nao-informado" }));
    const opcional = t => el("span", {}, t + " ", el("span", { class: "opcional", texto: "Opcional" }));
    const salvar = el("button", { type: "submit", class: "botao botao-primario", html: RC.I.check + "Salvar alterações" });
    const form = el("form", { class: "form" },
      titulo(RC.I.pessoa, "Dados básicos", "Informações para personalizar o Radar."),
      blocoFoto(),
      el("label", { class: "campo" }, "E-mail", el("input", { value: u.email, readonly: true })),
      u.emailVerified ? null : verificar(),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, opcional("Nome de exibição"),
           el("input", { name: "nome_exibicao", value: p.nome_exibicao || "", maxlength: "120", autocomplete: "nickname" })),
        el("label", { class: "campo" }, opcional("Curso ou área"),
           el("input", { name: "curso_area", value: p.curso_area || "", maxlength: "120" }))),
      RC.grupoVinculos(RC.vinculosDoPerfil(p), false),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, el("span", {}, "Seu estado ", el("span", { class: "obrigatorio", "aria-hidden": "true", texto: "*" })), uf)),
      RC.camposAcademicos(p),
      blocoOrcid(),
      el("p", { class: "caixa-info", html: RC.I.info },
         el("span", {}, el("strong", { texto: "Obrigatórios: e-mail e seu estado (vale \u201cPrefiro não informar\u201d)." }),
            " Os demais campos são opcionais. O que você é e seu estado servem para sugerir filtros e para o alcance (Estadual, Regional)." )),
      el("div", { class: "acoes" }, salvar, el("button", { type: "reset", class: "botao botao-secundario", texto: "Cancelar" })));
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!form.reportValidity()) return;
      const d = new FormData(form), t = n => (d.get(n) || "").toString().trim() || null;
      RC.ocupado(salvar, () => alterar({ nome_exibicao: t("nome_exibicao"), ...RC.lerVinculos(form), uf: t("uf"),
                                         curso_area: t("curso_area"), ...RC.lerAcademicos(form) },
                                         "Dados salvos.", RC.preferenciasMudaram));
    });
    return form;
  }

  // Foto opcional: o navegador recorta o centro, reduz para 160x160 e guarda no
  // próprio perfil (sem Cloud Storage). Salva na hora, sem esperar o botão.
  function blocoFoto() {
    const previa = el("span", { class: "avatar avatar-foto", "aria-hidden": "true" });
    const mostrar = () => {
      previa.replaceChildren(p && p.foto ? el("img", { src: p.foto, alt: "", width: "160", height: "160" })
                                         : document.createTextNode(FB.iniciais(p, u)));
      remover.hidden = !(p && p.foto);
    };
    const arquivo = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", id: "arquivo-foto", class: "sr-only" });
    const escolher = el("label", { for: "arquivo-foto", class: "botao botao-secundario", texto: "Escolher foto" });
    const remover = el("button", { type: "button", class: "link-botao", texto: "Remover foto" });
    arquivo.addEventListener("change", async () => {
      const f = arquivo.files && arquivo.files[0];
      arquivo.value = "";
      if (!f) return;
      let foto;
      try { foto = await RC.reduzirFoto(f); } catch (e) { return RC.mensagem(painel, e.message); }
      await alterar({ foto }, "Foto salva.");
      mostrar(); FB.atualizarAvatar(p, u);
    });
    remover.addEventListener("click", () => RC.ocupado(remover, async () => {
      await alterar({ foto: null }, "Foto removida.");
      mostrar(); FB.atualizarAvatar(p, u);
    }));
    const caixa = el("div", { class: "bloco-foto" }, previa,
      el("div", {}, el("strong", {}, "Foto ", el("span", { class: "opcional", texto: "Opcional" })),
        el("span", { class: "areas", style: "display:block",
                     texto: "Aparece na bolinha do menu da conta, só para você. JPEG, PNG ou WebP; o site reduz para 160x160." }),
        el("div", { class: "acoes" }, arquivo, escolher, remover)));
    mostrar();
    return caixa;
  }

  // ORCID: o registro público (pub.orcid.org, sem chave) traz nome, vínculo atual,
  // palavras-chave e produções. A consulta parte do navegador e só quando a pessoa pede.
  function blocoOrcid() {
    const botao = el("button", { type: "button", class: "botao botao-secundario", texto: "Buscar dados públicos do ORCID" });
    const saida = el("div", { class: "orcid-saida", "aria-live": "polite" });
    botao.addEventListener("click", () => RC.ocupado(botao, async () => {
      const form = botao.closest("form"), id = RC.PERFIS_EXTERNOS.orcid.normalizar(form.elements.orcid.value);
      if (!id) { saida.replaceChildren(el("p", { class: "alerta-laranja", texto: "Preencha um ORCID válido antes de buscar." })); return; }
      let r;
      try { r = await RC.lerOrcid(id); }
      catch (e) { saida.replaceChildren(el("p", { class: "alerta-laranja", texto: e.message })); return; }
      saida.replaceChildren(resumoOrcid(r, form));
    }));
    return el("div", { class: "bloco-orcid" }, botao,
      el("span", { class: "areas", style: "display:block",
                   texto: "Preenche nome e instituição e sugere áreas de interesse. Nada é salvo sem você confirmar. Lattes e LinkedIn não oferecem consulta aberta, por isso ficam só como link." }),
      saida);
  }

  function resumoOrcid(r, form) {
    const linhas = [["Nome", r.nome], ["Vínculo atual", r.vinculo], ["Palavras-chave", r.palavras.join(", ")],
                    ["Produções públicas", r.producoes ? String(r.producoes) : ""]].filter(l => l[1]);
    const lista = el("dl", { class: "orcid-dados" }, ...linhas.flatMap(([k, v]) => [el("dt", { texto: k }), el("dd", { texto: v })]));
    const acoes = [];
    if (r.nome || r.instituicao) {
      const b = el("button", { type: "button", class: "botao botao-secundario", texto: "Usar nome e instituição no formulário" });
      b.addEventListener("click", () => {
        if (r.nome) form.elements.nome_exibicao.value = r.nome;
        if (r.instituicao) form.elements.instituicao.value = r.instituicao;
        RC.mensagem(painel, "Campos preenchidos. Confira e clique em Salvar alterações.", true);
      });
      acoes.push(b);
    }
    const sugestao = el("div", { class: "orcid-areas" });
    acoes.push(sugestao);
    RC.dados().then(d => {
      const nomes = d.areas || {}, atuais = new Set(p && p.areas || []);
      const achadas = RC.areasDoTexto([...r.palavras, ...r.titulos].join(" . "), d.areas_termos || {})
                        .filter(a => !atuais.has(a));
      if (!achadas.length) return;
      const b = el("button", { type: "button", class: "botao botao-secundario",
                               texto: "Incluir " + RC.listaE(achadas.map(a => nomes[a] || a)) + " nos interesses" });
      b.addEventListener("click", () => RC.ocupado(b, async () => {
        await alterar({ areas: [...atuais, ...achadas].slice(0, 20) }, "Áreas incluídas nos seus interesses.", RC.preferenciasMudaram);
        b.remove();
      }));
      sugestao.replaceChildren(b);
    }).catch(() => {});
    return el("div", { class: "caixa-info orcid-resumo" }, el("strong", { texto: "Dados públicos do ORCID " + r.id }), lista,
              el("div", { class: "acoes" }, ...acoes));
  }

  function verificar() {
    const b = el("button", { type: "button", class: "link-botao", texto: "Reenviar e-mail de confirmação" });
    b.addEventListener("click", () => RC.ocupado(b, async () => {
      try { await FB.enviarVerificacao(u); RC.mensagem(painel, "Enviamos o e-mail de confirmação para " + u.email + ".", true); }
      catch (e) { RC.mensagem(painel, FB.traduzErro(e)); }
    }));
    return el("p", { class: "alerta-laranja", html: RC.I.info }, el("span", {}, "Seu e-mail ainda não foi confirmado. ", b));
  }

  async function abaInteresses() {
    let dadosAreas = {}, emBreve = new Set();
    try { const d = await RC.dados(); dadosAreas = d; emBreve = RC.tiposEmBreve(d); } catch (e) { /* segue com o que houver */ }
    const salvar = el("button", { type: "submit", class: "botao botao-primario", html: RC.I.check + "Salvar interesses" });
    const form = el("form", { class: "form" },
      titulo(RC.I.alvo, "Interesses", "Áreas, tipos, alcance e idioma viram os filtros da lista de oportunidades."),
      RC.grupoAreas("Áreas de interesse", dadosAreas, p.areas, RC.I.camadas),
      RC.grupoPilulas("Tipos de oportunidades", "tipo", RC.TIPOS, p.tipos, "checkbox", RC.I.maleta, null, emBreve),
      RC.grupoPilulas("Alcance", "alcance", RC.ALCANCES, p.alcances || [], "checkbox", RC.I.aviao,
        p.uf && p.uf !== "nao-informado" ? "Em relação ao seu estado (" + p.uf + ")." : "Sem estado no perfil, Estadual e Regional não se aplicam."),
      RC.grupoPilulas("Idioma", "idioma", RC.IDIOMAS, p.idiomas || [], "checkbox", RC.I.documento),
      el("p", { class: "areas" }, "Quer a sugestão pelo seu perfil? ", el("a", { href: "personalizar.html", texto: "Personalizar e restaurar sugestão" })),
      el("div", { class: "acoes" }, salvar));
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      RC.ocupado(salvar, () => alterar({ areas: RC.marcados(form, "area"), tipos: RC.marcados(form, "tipo"),
                                         alcances: RC.marcados(form, "alcance"), idiomas: RC.marcados(form, "idioma") },
                                       "Interesses salvos. A lista já usa suas escolhas.", RC.preferenciasMudaram));
    });
    return form;
  }

  function abaAcompanhando() {
    const cabecalho = () => titulo(RC.I.olhoAberto, "Acompanhando", "Oportunidades salvas que você quer acompanhar de perto.");
    // A aba aparece na hora; a lista entra quando os favoritos chegarem.
    const caixa = el("div", { class: "form", "aria-busy": "true" }, cabecalho(),
      el("p", { class: "areas", role: "status", texto: "Carregando suas oportunidades acompanhadas…" }));
    const desenharAba = async () => {
      let itens = [], favs = [];
      const favsPendente = favoritosPendente || FB.listarFavoritos(u.uid);
      favoritosPendente = null;  // depois da primeira vez, sempre lê de novo
      try { [itens, favs] = await Promise.all([RC.dados().then(d => d.itens), favsPendente]); }
      catch (e) { return caixa.replaceChildren(el("p", { class: "msg", texto: FB.traduzErro(e) })); }
      const { ul, total } = listaAcompanhando(u.uid, itens, favs, desenharAba, t => RC.mensagem(painel, t));
      const porId = new Map(itens.map(i => [i.id, i]));
      const outros = favs.filter(f => !f.acompanhar && porId.has(f.item_id));
      // Agenda só dos favoritos (.ics), montada no aparelho, com os prazos que ainda não passaram.
      const hoje = RC.dataLocal(RC.isoSP(new Date()));
      const comPrazo = favs.map(f => porId.get(f.item_id)).filter(i => i && RC.dataLocal(i.prazo) && RC.dataLocal(i.prazo) >= hoje);
      const agenda = el("button", { type: "button", class: "botao botao-secundario", id: "agenda-favoritos",
                                    html: RC.I.calendario + "Prazos dos favoritos na agenda (.ics)" });
      agenda.addEventListener("click", () => {
        if (RC.baixarIcs(comPrazo, "prazos-favoritos.ics")) {
          RC.mensagem(painel, "Arquivo baixado com " + comPrazo.length + (comPrazo.length === 1 ? " prazo" : " prazos")
            + ". Abra-o na sua agenda. Cada prazo traz lembrete 3 dias antes.", true);
        } else RC.mensagem(painel, "Nenhum dos seus favoritos tem prazo em aberto.");
      });
      const blocoAgenda = favs.length ? el("div", { class: "acoes" }, agenda) : null;
      const lista = el("ul", { class: "lista-acompanhando" }, ...outros.map(f => {
        const i = porId.get(f.item_id);
        const b = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.olhoAberto + "Acompanhar" });
        b.addEventListener("click", () => RC.ocupado(b, async () => {
          try { await FB.definirAcompanhar(u.uid, f.item_id, true); } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
          desenharAba();
        }));
        return el("li", {}, el("div", {},
            el("a", { href: "oportunidade.html?id=" + encodeURIComponent(i.id), texto: i.titulo }),
            el("div", { class: "areas", texto: i.fonte + " · " + RC.contagem(i.prazo) }),
            RC.mudouDesde(i, f) ? seloMudou() : null),
          el("div", { class: "acoes" }, b));
      }));
      caixa.removeAttribute("aria-busy");
      caixa.replaceChildren(...[
        cabecalho(),
        blocoAgenda,
        total ? ul : el("p", { class: "areas", texto: "Você ainda não acompanha nenhuma oportunidade. Abra uma oportunidade salva e ligue \u201cAcompanhar\u201d." }),
        el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto:
          "O selo \u201cMudou desde a sua última visita\u201d aparece quando o prazo mudou ou saiu retificação depois da última vez que você abriu a oportunidade." })),
        outros.length ? el("h3", { texto: "Outros favoritos" }) : null, outros.length ? lista : null,
      ].filter(Boolean));  // replaceChildren escreveria null como o texto "null"
    };
    desenharAba();
    return caixa;
  }

  // O Radar não envia e-mails (nem newsletter): os alertas aparecem no próprio site.
  // Quem autorizou a newsletter antes pode retirar a autorização aqui.
  function abaNotificacoes() {
    const ok = t => el("li", { html: RC.I.check }, el("span", { texto: t }));
    const partes = [titulo(RC.I.sino, "Alertas", "O Radar não envia e-mails: os avisos aparecem no próprio site."),
      el("ul", { class: "lista-ok" },
        ok("Na página inicial: oportunidades das suas áreas e dos seus grupos, com o selo do que é novo."),
        ok("Em Acompanhando: o selo “Mudou” quando o prazo de um salvo muda ou sai retificação."),
        ok("Em Meus grupos: as oportunidades de cada grupo de pesquisa ou de extensão."),
        ok("Na sua agenda, com o calendário de todos os prazos, o arquivo só dos favoritos (em Acompanhando) ou o de uma oportunidade. Todos trazem lembrete 3 dias antes.")),
      el("div", { class: "acoes" },
        el("a", { class: "botao botao-secundario", href: "calendario.html", html: RC.I.calendario + "Assinar o calendário" }),
        el("a", { class: "botao botao-secundario", href: "grupos.html", texto: "Meus grupos" }))];
    if (p.quer_newsletter) partes.push(retirarNewsletter());
    return el("div", { class: "form" }, ...partes);
  }

  function retirarNewsletter() {
    const b = el("button", { type: "button", class: "botao botao-secundario", texto: "Retirar autorização" });
    b.addEventListener("click", () => RC.ocupado(b, () => alterar({ quer_newsletter: false }, "Autorização retirada.", () => desenhar())));
    return el("p", { class: "caixa-info", html: RC.I.info },
      el("span", { texto: "Você autorizou a newsletter em " + quando(p.newsletter_em) + ", mas ela não será enviada. " }), b);
  }

  // Aceite dos termos: cria o perfil (quem entrou por link pela primeira vez)
  // ou registra a nova versão.
  function blocoAceite() {
    const termos = el("input", { type: "checkbox", required: true });
    const aceitar = el("button", { type: "submit", class: "botao botao-primario", texto: "Aceitar e continuar" });
    const f = el("form", { class: "alerta-laranja form" },
      el("strong", { texto: semPerfil ? "Para usar a conta, aceite os Termos de Uso e a Política de Privacidade."
                                      : "Atualizamos os Termos de Uso e a Política de Privacidade." }),
      el("label", { class: "marcar" }, termos,
         el("span", {}, "Li e aceito os ", el("a", { href: "termos.html", target: "_blank", texto: "Termos de Uso" }),
            " e a ", el("a", { href: "privacidade.html", target: "_blank", texto: "Política de Privacidade" }),
            " (versão " + FB.VERSAO_TERMOS + "), e declaro ter 18 anos ou mais.")),
      aceitar,
      el("p", { class: "areas", texto: "Se não quiser aceitar, você pode baixar seus dados e excluir a conta logo abaixo." }));
    f.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!f.reportValidity()) return;
      RC.ocupado(aceitar, async () => {
        try {
          if (semPerfil) await FB.criarPerfil(u.uid, {});
          else await FB.alterarPerfil(u.uid, { termos_versao: FB.VERSAO_TERMOS }, p);
        } catch (e) { return RC.mensagem(painel, FB.traduzErro(e)); }
        location.replace(semPerfil ? "personalizar.html" : "conta.html?aba=privacidade");
      });
    });
    return f;
  }

  function abaPrivacidade() {
    const partes = [titulo(RC.I.escudo, "Privacidade e dados", "Seus dados, consentimentos e direitos (LGPD).")];
    if (precisaAceitar) partes.push(blocoAceite());
    partes.push(el("p", { class: "caixa-info", html: RC.I.escudo },
      el("span", {}, "Seguimos o princípio da ", el("strong", { texto: "minimização de dados" }),
         ": são obrigatórios só o e-mail, o que você é e seu estado, e nos dois últimos vale \u201cPrefiro não informar\u201d. " +
         "Os dados da conta ficam no Firebase (Google), com o banco de dados em São Paulo.")));
    if (p) {
      partes.push(el("h3", { texto: "Consentimentos" }),
        el("p", { class: "areas", texto: "Termos de Uso e Política de Privacidade: versão " + p.termos_versao +
                                          ", aceitos em " + quando(p.consentimento_em) + "." }));
      if (p.quer_newsletter) partes.push(retirarNewsletter());
    }
    const acao = (icone, t, d, fn, perigo) => {
      const b = el("button", { type: "button", class: perigo ? "perigo" : null, html: icone },
        el("div", {}, el("strong", { texto: t }), el("span", { texto: d })), el("span", { html: RC.I.seta }));
      b.addEventListener("click", () => fn(b));
      return b;
    };
    const lugarExclusao = el("div", {});
    partes.push(el("h3", { texto: "Seus direitos" }), el("div", { class: "lista-acoes" },
      acao(RC.I.baixar, "Baixar meus dados", "Cópia de tudo o que está na sua conta, em arquivo JSON.", b => RC.ocupado(b, baixar)),
      acao(RC.I.documento, "Política de Privacidade e Termos", "Como tratamos seus dados e como exercer seus direitos.",
           () => { location.href = "privacidade.html"; }),
      acao(RC.I.lixeira, "Excluir minha conta", "Apaga na hora seus favoritos, seu perfil e sua conta.",
           () => lugarExclusao.replaceChildren(formExclusao()), true)), lugarExclusao);
    return el("div", { class: "form" }, ...partes);
  }

  async function baixar() {
    try {
      const copia = await FB.exportar();
      const url = URL.createObjectURL(new Blob([JSON.stringify(copia, null, 2)], { type: "application/json" }));
      const a = el("a", { href: url, download: "meus-dados-radar-de-oportunidades.json" });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      RC.mensagem(painel, "Arquivo com seus dados baixado.", true);
    } catch (e) { RC.mensagem(painel, FB.traduzErro(e)); }
  }

  // Exclusão: confirmação explícita + senha (login recente) antes de apagar.
  function formExclusao() {
    const certeza = el("input", { type: "checkbox", required: true });
    const senha = el("input", { type: "password", autocomplete: "current-password" });
    const excluir = el("button", { type: "submit", class: "botao botao-perigo", html: RC.I.lixeira + "Excluir definitivamente" });
    const f = el("form", { class: "alerta-laranja form", "aria-labelledby": "titulo-exclusao" },
      el("strong", { id: "titulo-exclusao", texto: "Excluir minha conta" }),
      el("p", { texto: "Apaga agora, de forma definitiva, seus favoritos, seu perfil e sua conta de login. Não dá para desfazer." }),
      el("label", { class: "marcar" }, certeza, el("span", { texto: "Entendo e quero excluir minha conta." })),
      el("label", { class: "campo" }, "Senha atual (se você criou uma)", el("span", { class: "senha" }, senha,
         el("button", { type: "button", class: "mostrar-senha", "aria-label": "Mostrar senha", "aria-pressed": "false", html: RC.I.olho }))),
      excluir);
    const executar = async () => {
      await FB.excluirConta();
      try { localStorage.removeItem("radar-perfil-aplicado"); } catch (e) { /* ok */ }
      location.replace("entrar.html?motivo=excluida");
    };
    f.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!f.reportValidity()) return;
      RC.ocupado(excluir, async () => {
        try {
          if (senha.value) await FB.reautenticar(senha.value);
          await executar();
        } catch (e) {
          if (e.code === "auth/requires-recent-login") return f.replaceWith(pedirSenha(executar, "Confirmar e excluir"));
          RC.mensagem(f, FB.traduzErro(e));
        }
      });
    });
    setTimeout(() => certeza.focus(), 0);
    return f;
  }

  function abaSeguranca() {
    const trocar = el("button", { type: "submit", class: "botao botao-primario", texto: "Salvar nova senha" });
    const nova = el("input", { type: "password", name: "nova", autocomplete: "new-password", required: true, minlength: "8" });
    const conf = el("input", { type: "password", name: "confirmar", autocomplete: "new-password", required: true, minlength: "8" });
    const conferir = () => {
      nova.setCustomValidity(/[a-zA-Z]/.test(nova.value) && /\d/.test(nova.value) ? "" : "Use letras e números na senha.");
      conf.setCustomValidity(conf.value && conf.value !== nova.value ? "As senhas não conferem." : "");
    };
    nova.addEventListener("input", conferir); conf.addEventListener("input", conferir);
    const olho = () => el("button", { type: "button", class: "mostrar-senha", "aria-label": "Mostrar senha", "aria-pressed": "false", html: RC.I.olho });
    const form = el("form", { class: "form" },
      titulo(RC.I.cadeado, "Segurança", "A senha fica só no serviço de login do Firebase, protegida."),
      el("label", { class: "campo" }, "E-mail da conta", el("input", { value: u.email, readonly: true })),
      el("div", { class: "grade-campos" },
        el("label", { class: "campo" }, "Nova senha", el("span", { class: "senha" }, nova, olho())),
        el("label", { class: "campo" }, "Confirmar nova senha", el("span", { class: "senha" }, conf, olho()))),
      el("p", { class: "areas", texto: "Pelo menos 8 caracteres, com letras e números. Se você entrou só por link, use isto para criar uma senha." }),
      trocar);
    const lugar = el("div", {});
    const salvarSenha = async () => {
      await FB.trocarSenha(nova.value);
      form.reset();
      RC.mensagem(painel, "Senha alterada.", true);
    };
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      conferir();
      if (!form.reportValidity()) return;
      RC.ocupado(trocar, async () => {
        try { await salvarSenha(); }
        catch (e) {
          if (e.code === "auth/requires-recent-login") return lugar.replaceChildren(pedirSenha(salvarSenha, "Confirmar e trocar a senha"));
          RC.mensagem(painel, FB.traduzErro(e));
        }
      });
    });
    const sair = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.sair + "Sair da conta" });
    sair.addEventListener("click", () => RC.ocupado(sair, async () => {
      await FB.sair(); location.replace("entrar.html?motivo=saiu");
    }));
    return el("div", { class: "form" }, form, lugar, el("h3", { texto: "Acesso" }), el("div", { class: "acoes" }, sair));
  }

  // Roteiro de primeiros passos: aparece na aba Perfil até a pessoa ocultar.
  // A escolha fica só neste aparelho (localStorage).
  const CHAVE_PASSOS = "radar-primeiros-passos";
  function primeirosPassos() {
    try { if (localStorage.getItem(CHAVE_PASSOS) === "oculto") return null; } catch (e) { /* segue mostrando */ }
    const passo = (href, t, d) => el("li", {}, el("a", { href, texto: t }), " " + d);
    const ocultar = el("button", { type: "button", class: "botao botao-secundario", texto: "Ocultar roteiro" });
    const caixa = el("section", { class: "caixa-info passos-conta", id: "primeiros-passos", "aria-labelledby": "passos-titulo", html: RC.I.info },
      el("div", {},
        el("h2", { id: "passos-titulo", texto: "Primeiros passos" }),
        el("ol", {},
          passo("conta.html?aba=interesses", "Escolha seus interesses.", "A página inicial passa a sugerir filtros para você."),
          passo("./", "Salve uma oportunidade.", "Use a estrela de qualquer item da lista."),
          passo("conta.html?aba=acompanhando", "Acompanhe os salvos.", "Prazos e mudanças aparecem na aba Acompanhando."),
          passo("calendario.html", "Assine o calendário de prazos.", "Os prazos entram na sua agenda."),
          passo("grupos.html", "Cadastre grupos ou estudos.", "Assim o Radar avisa sobre chamadas ligadas a eles."),
          passo("guia.html", "Conheça o Guia do Radar.", "Tem trilhas acadêmicas e perguntas frequentes.")),
        el("div", { class: "acoes" }, ocultar)));
    ocultar.addEventListener("click", () => {
      try { localStorage.setItem(CHAVE_PASSOS, "oculto"); } catch (e) { /* só some nesta visita */ }
      caixa.remove();
      $("titulo").focus();
    });
    return caixa;
  }

  // Sugestões enviadas com o nome (as anônimas não ficam ligadas à conta).
  async function abaSugestoes() {
    const TIPOS_SUG = { ideia: "Ideia", problema: "Problema", elogio: "Elogio", outro: "Outro" };
    const nova = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.megafone + "Enviar sugestão com o meu nome" });
    nova.addEventListener("click", () => window.radarSugestao && window.radarSugestao.abrir({ identificada: true }));
    const cabeca = [titulo(RC.I.megafone, "Minhas sugestões", "As que você enviou com o seu nome, com a resposta da equipe do Radar."),
      el("p", { class: "areas", texto: "As sugestões anônimas não ficam ligadas à sua conta e por isso não aparecem aqui." })];
    let lista;
    try { lista = await FB.minhasSugestoes(u.uid); } catch (e) { return el("div", { class: "form" }, ...cabeca, el("p", { class: "msg", texto: FB.traduzErro(e) })); }
    if (!lista.length) {
      return el("div", { class: "form" }, ...cabeca,
        el("p", { texto: "Você ainda não enviou sugestão com o seu nome. Em \u201cDar sugestão\u201d, no rodapé, escolha receber resposta." }),
        el("div", { class: "acoes" }, nova));
    }
    const itens = lista.map(x => {
      const apagar = el("button", { type: "button", class: "botao botao-secundario", html: RC.I.lixeira + "Apagar" });
      const li = el("li", { class: "sugestao-minha" },
        el("p", { class: "areas", texto: (TIPOS_SUG[x.tipo] || x.tipo) + (x.criado_em ? " · " + RC.fmtData.format(x.criado_em) : "") }),
        el("p", { texto: x.texto }),
        x.resposta
          ? el("div", { class: "resposta-equipe" }, el("strong", { texto: "Resposta da equipe" + (x.respondido_em ? " · " + RC.fmtData.format(x.respondido_em) : "") }),
              el("p", { texto: x.resposta }))
          : el("p", { class: "areas", texto: "Aguardando resposta." }),
        el("div", { class: "acoes" }, apagar));
      apagar.addEventListener("click", async () => {
        if (!await RC.confirmar("Apagar esta sugestão? A resposta também some.", "Apagar")) return apagar.focus();
        try { await FB.apagarSugestao(x.id); await desenhar(); } catch (e) { RC.mensagem(li, FB.traduzErro(e)); }
      });
      return li;
    });
    return el("div", { class: "form" }, ...cabeca, el("ul", { class: "lista-sugestoes" }, ...itens), el("div", { class: "acoes" }, nova));
  }

  async function desenhar() {
    const f = semPerfil ? abaPrivacidade
      : { perfil: abaPerfil, interesses: abaInteresses, acompanhando: abaAcompanhando, notificacoes: abaNotificacoes, sugestoes: abaSugestoes, privacidade: abaPrivacidade, seguranca: abaSeguranca }[aba];
    const passos = !precisaAceitar && aba === "perfil" ? primeirosPassos() : null;
    painel.replaceChildren(...[passos, await f()].filter(Boolean));
  }
  await desenhar();
  if (precisaAceitar) RC.mensagem(painel, semPerfil ? "Falta só aceitar os termos para começar a usar sua conta."
                                                    : "Para continuar usando a conta, aceite a versão atual dos termos.");
}

if (!FB.configurado) RC.indisponivel($("area"));
else principal();
