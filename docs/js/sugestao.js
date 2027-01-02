// Radar de Oportunidades: botão "Dar sugestão" no rodapé de todas as páginas e o
// formulário. Por padrão a sugestão é ANÔNIMA: vai para a coleção "sugestoes" do
// Firestore sem conta, e-mail ou identificador da pessoa e só quem administra lê.
// Quem tem conta pode escolher enviar com o nome para receber resposta, que aparece
// em Minha conta > Minhas sugestões. Ver firestore.rules.
"use strict";
(() => {
  const MODULO_FIREBASE = new URL("firebase.js", document.currentScript.src).href;
  const TIPOS = { ideia: "Ideia", problema: "Problema", elogio: "Elogio", outro: "Outro" };

  // Lido na hora do clique: no index, conta-config.js é carregado depois deste arquivo.
  function podeEnviar() {
    const fb = (window.RADAR_CONTA || {}).firebase || {};
    return !!(fb.apiKey && fb.projectId && fb.appId && fb.authDomain);
  }

  function criar(tag, atributos = {}, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(atributos)) {
      if (v == null || v === false) continue;
      if (k === "texto") e.textContent = v; else e.setAttribute(k, v === true ? "" : v);
    }
    e.append(...filhos.filter(f => f != null && f !== false));
    return e;
  }

  // ---- convite no rodapé (a faixa "Versão de testes" do topo saiu em 16/12/2026)
  const abrir = criar("button", { type: "button", class: "link-sugestao", id: "dar-sugestao", "aria-haspopup": "dialog", texto: "Dar sugestão" });
  const convite = criar("p", { class: "rodape-sugestao" }, "Encontrou um problema ou tem uma ideia? ", abrir, " · ",
    criar("a", { href: new URL("../ideias.html", document.currentScript.src).href, texto: "Mural de ideias" }));
  // Lembrete fixo em todas as páginas: projeto de extensão em atualização constante.
  const extensao = criar("p", { class: "rodape-extensao" }, "Projeto de extensão da Ufal, em atualização constante. ",
    criar("a", { href: new URL("../guia.html#novidades", document.currentScript.src).href, texto: "Novidades da semana" }));
  // Tema: automático (segue o aparelho), claro ou escuro. A escolha fica no aparelho
  // (localStorage) e um script no <head> de cada página a aplica antes de desenhar.
  const CHAVE_TEMA = "radar-tema";
  const temaGuardado = () => { try { return localStorage.getItem(CHAVE_TEMA) || "auto"; } catch (e) { return "auto"; } };
  function aplicarTema(tema) {
    const raiz = document.documentElement;
    if (tema === "claro" || tema === "escuro") raiz.dataset.tema = tema; else delete raiz.dataset.tema;
    // Imagens com versão para fundo escuro (brasão da Ufal) seguem a escolha.
    for (const fonte of document.querySelectorAll("picture source[data-media-original], picture source[media*='prefers-color-scheme']")) {
      if (!fonte.dataset.mediaOriginal) fonte.dataset.mediaOriginal = fonte.getAttribute("media");
      fonte.setAttribute("media", tema === "escuro" ? "all" : tema === "claro" ? "not all" : fonte.dataset.mediaOriginal);
      // O navegador nem sempre escolhe a imagem de novo só porque o media mudou:
      // recolocar o <img> força a nova escolha.
      const img = fonte.parentElement && fonte.parentElement.querySelector("img");
      if (img) img.replaceWith(img.cloneNode(true));
    }
  }
  const seletorTema = criar("select", { id: "escolha-tema" },
    ...[["auto", "Automático"], ["claro", "Claro"], ["escuro", "Escuro"]].map(([v, r]) => criar("option", { value: v, texto: r })));
  seletorTema.value = temaGuardado();
  seletorTema.addEventListener("change", () => {
    try { if (seletorTema.value === "auto") localStorage.removeItem(CHAVE_TEMA); else localStorage.setItem(CHAVE_TEMA, seletorTema.value); }
    catch (e) { /* sem armazenamento: vale só nesta página */ }
    aplicarTema(seletorTema.value);
  });
  aplicarTema(seletorTema.value);
  const tema = criar("p", { class: "rodape-tema" }, criar("label", { for: "escolha-tema", texto: "Tema" }), seletorTema);

  const rodape = document.querySelector(".rodape-dentro");
  if (rodape) rodape.append(extensao, convite, tema); else document.body.append(criar("footer", { class: "rodape" }, criar("div", { class: "rodape-dentro" }, extensao, convite, tema)));

  // ---- formulário (diálogo)
  const opcoes = (nome, valores, obrigatorio) => Object.entries(valores).map(([v, r], n) =>
    criar("label", { class: "chip-check" }, criar("input", { type: "radio", name: nome, value: v, required: obrigatorio && n === 0 }), r));
  const texto = criar("textarea", { name: "texto", id: "sugestao-texto", required: true, minlength: "3", maxlength: "2000", rows: "5",
    placeholder: "O que você achou? O que faltou? Encontrou algum problema?" });
  const contador = criar("span", { class: "areas", "aria-live": "polite", texto: "0/2000" });
  const enviar = criar("button", { type: "submit", class: "botao botao-primario", texto: "Enviar sugestão" });
  const fechar = criar("button", { type: "button", class: "botao botao-secundario", texto: "Fechar" });
  const xis = criar("button", { type: "button", class: "sugestao-fechar", "aria-label": "Fechar", texto: "\u00d7" });
  const status = criar("p", { class: "sugestao-status", role: "status", hidden: true });
  // Campo-isca: invisível para pessoas (e fora da ordem do Tab). Robô que preenche tudo
  // recebe "enviado" e nada é gravado. Com o limite por sessão, protege a cota gratuita do Firebase.
  const isca = criar("input", { type: "text", name: "site", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" });
  const titulo = criar("h2", { id: "sugestao-titulo", texto: "Sua opinião sobre o Radar" });
  const PLACEHOLDER = "O que você achou? O que faltou? Encontrou algum problema?";
  const LIMITE_SESSAO = 5, CHAVE_ENVIOS = "radar-sugestoes-enviadas";
  const enviadas = () => { try { return Number(sessionStorage.getItem(CHAVE_ENVIOS)) || 0; } catch (e) { return 0; } };
  const contarEnvio = () => { try { sessionStorage.setItem(CHAVE_ENVIOS, String(enviadas() + 1)); } catch (e) { /* sem armazenamento */ } };
  let contexto = {};  // { pagina } quando aberto por "Avisar erro" numa oportunidade
  const raiz = new URL("../", document.currentScript.src).href;
  const temConta = () => { try { return localStorage.getItem("radar-com-conta") === "1"; } catch (e) { return false; } };
  const explicacao = criar("p", { class: "areas", "aria-live": "polite" });
  // O texto acompanha a escolha: o que fica guardado e onde aparece a resposta.
  function explicar() {
    const identificada = form.querySelector("input[name=modo]:checked")?.value === "identificada";
    const voltar = encodeURIComponent(location.pathname.split("/").pop() + location.search);
    explicacao.replaceChildren(...(!identificada
      ? ["Não guardamos sua conta, e-mail nem outro dado seu e por isso não há como responder. Não escreva nome, telefone ou e-mail no texto."]
      : temConta()
        ? ["Guardamos o seu nome de exibição junto da sugestão. Só a equipe do Radar lê. A resposta aparece em ",
           criar("a", { href: raiz + "conta.html?aba=sugestoes", texto: "Minha conta, Minhas sugestões" }), "."]
        : ["Para receber resposta é preciso ter conta. ", criar("a", { href: raiz + "entrar.html?voltar=" + voltar, texto: "Entre ou crie a sua" }),
           " e depois envie de novo. Também dá para enviar anônima."]));
  }
  const form = criar("form", { class: "form", method: "dialog", novalidate: false },
    criar("div", { class: "sugestao-topo" }, titulo, xis),
    criar("fieldset", { class: "chips-escolha" }, criar("legend", { texto: "Como enviar" }),
      ...opcoes("modo", { anonima: "Anônima", identificada: "Com o meu nome, para receber resposta" }, true)),
    explicacao,
    criar("fieldset", { class: "chips-escolha" }, criar("legend", { texto: "É sobre" }), ...opcoes("tipo", TIPOS, true)),
    criar("fieldset", { class: "chips-escolha notas" }, criar("legend", { texto: "Que nota você dá ao Radar? (opcional)" }),
      ...opcoes("nota", { 1: "1", 2: "2", 3: "3", 4: "4", 5: "5" }, false)),
    criar("label", { class: "campo", for: "sugestao-texto" }, "Conte para a gente", texto, contador),
    criar("label", { class: "isca" }, "Não preencha este campo", isca),
    status,
    criar("div", { class: "acoes" }, enviar, fechar));
  const dialogo = criar("dialog", { class: "dialogo-sugestao", "aria-labelledby": "sugestao-titulo" }, form);
  document.body.append(dialogo);
  form.querySelector("input[name=modo][value=anonima]").defaultChecked = true;  // reset() volta para anônima
  for (const r of form.querySelectorAll("input[name=modo]")) r.addEventListener("change", explicar);
  explicar();

  texto.addEventListener("input", () => { contador.textContent = texto.value.length + "/2000"; });
  function abrirDialogo(opcoes = {}) {
    contexto = { pagina: opcoes.pagina };
    titulo.textContent = opcoes.titulo || "Sua opinião sobre o Radar";
    texto.placeholder = opcoes.dica || PLACEHOLDER;
    const pode = podeEnviar();
    status.hidden = true; enviar.disabled = !pode;
    if (!pode) mostrar("O envio de sugestões ainda não está disponível.", false);
    form.querySelector(`input[name=modo][value=${opcoes.identificada ? "identificada" : "anonima"}]`).checked = true;
    explicar();
    const marcado = opcoes.tipo && form.querySelector(`input[name=tipo][value="${opcoes.tipo}"]`);
    if (marcado) marcado.checked = true;
    dialogo.showModal();
    (marcado ? texto : form.querySelector("input[name=tipo]")).focus();
  }
  abrir.addEventListener("click", () => abrirDialogo());
  // Usado por "Avisar erro" (js/oportunidade.js): abre já como "Problema" e guarda o id do item.
  window.radarSugestao = { abrir: abrirDialogo, disponivel: podeEnviar };
  fechar.addEventListener("click", () => dialogo.close());
  xis.addEventListener("click", () => dialogo.close());

  function mostrar(msg, ok) {
    status.textContent = msg;
    status.className = "sugestao-status msg" + (ok ? " ok" : "");
    status.hidden = false;
    status.scrollIntoView({ block: "nearest" });
  }

  // ---- Aviso de entrada e OK de privacidade (LGPD).
  // Sem conta conectada: o aviso do projeto de extensão aparece a cada visita (uma vez por
  // aba, em sessionStorage), com o OK sobre cookies e armazenamento no aparelho.
  // Com conta: nada do projeto (só as novidades da semana, em novidades.js) e o OK de
  // privacidade uma única vez por versão do texto. Não abre em Privacidade e Termos, que
  // o próprio aviso indica. Só fecha pelo botão (Esc não fecha).
  const CHAVE_AVISO = "radar-aviso-extensao";
  const CHAVE_OK = "radar-ok-privacidade";
  const VERSAO_OK = "2026-12-28";  // mude quando o texto do armazenamento mudar: o OK é pedido de novo
  const paginaAtual = location.pathname.split("/").pop();
  let comConta = false, avisoVisto = true, okDado = true;
  try {
    comConta = localStorage.getItem("radar-com-conta") === "1";
    avisoVisto = comConta || sessionStorage.getItem(CHAVE_AVISO) === "1";
    okDado = localStorage.getItem(CHAVE_OK) === VERSAO_OK;
  } catch (e) { /* sem armazenamento: não insiste */ }
  const precisa = !avisoVisto || (comConta && !okDado);
  if (precisa && !["privacidade.html", "termos.html"].includes(paginaAtual)) {
    const base = new URL("../", document.currentScript.src).href;
    const privacidade = criar("div", { class: "aviso-privacidade" },
      criar("h3", { texto: "Cookies e armazenamento no aparelho" }),
      criar("p", { texto: "O Radar não usa cookies de rastreamento nem de publicidade e não tem ferramenta de estatística de visitas. " +
        "Para funcionar, ele guarda no seu navegador seus filtros, o tema escolhido, favoritos sem conta, listas de inscrição e os avisos já vistos, além de uma cópia das páginas para uso sem internet." +
        (comConta ? " Como você tem conta, o Firebase (Google) também guarda a sua sessão de acesso neste aparelho." : "") }),
      criar("p", {}, "O site é hospedado no GitHub Pages, que registra dados técnicos de acesso por segurança. Os detalhes estão na ",
        criar("a", { href: base + "privacidade.html", texto: "Política de Privacidade" }), " e nos ",
        criar("a", { href: base + "termos.html", texto: "Termos de uso" }), "."));
    const ok = criar("button", { type: "button", class: "botao botao-primario", id: "aviso-entendi",
                                 texto: avisoVisto ? "Ok, concordo" : "Entendi e concordo" });
    const titulo = avisoVisto ? "Privacidade no Radar" : "Boas-vindas ao Radar de Oportunidades";
    const texto = avisoVisto ? criar("div", { id: "aviso-texto" }, privacidade) : criar("div", { id: "aviso-texto" },
      criar("p", { texto: "O Radar é um projeto de extensão da Universidade Federal de Alagoas (Unidade Educacional Penedo) e ainda está em desenvolvimento." }),
      criar("p", { texto: "A base de dados está em expansão com novas fontes oficiais e o site recebe melhorias toda semana. Por isso alguma oportunidade pode faltar ou vir com dados incompletos." }),
      criar("p", { texto: "Confira sempre o prazo e as regras no edital oficial antes de se inscrever." }),
      criar("p", {}, "Ainda há muito a melhorar, como as seções de empregos e estágios, que vêm em breve. Sua ideia ajuda. Use \u201cDar sugestão\u201d no rodapé ou o ",
        criar("a", { href: base + "ideias.html", texto: "Mural de ideias" }), ". Veja também as ",
        criar("a", { href: base + "guia.html#novidades", texto: "novidades da semana" }), " e as ",
        criar("a", { href: base + "guia.html#melhorias", texto: "possibilidades de melhoria" }), "."),
      privacidade);
    const aviso = criar("dialog", { class: "dialogo-aviso", id: "aviso-extensao", "aria-labelledby": "aviso-titulo",
                                     "aria-describedby": "aviso-texto" },
      criar("h2", { id: "aviso-titulo", texto: titulo }), texto, criar("div", { class: "acoes" }, ok));
    aviso.addEventListener("cancel", ev => ev.preventDefault());  // Esc não fecha: é preciso dar o ok
    ok.addEventListener("click", () => {
      try { sessionStorage.setItem(CHAVE_AVISO, "1"); localStorage.setItem(CHAVE_OK, VERSAO_OK); } catch (e) { /* ok */ }
      aviso.close(); aviso.remove();
    });
    document.body.append(aviso);
    aviso.showModal();
    ok.focus();
  }

  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    const d = new FormData(form);
    const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const campos = {
      tipo: d.get("tipo"),
      texto: texto.value.trim(),
      nota: d.get("nota") ? Number(d.get("nota")) : null,
      pagina: (contexto.pagina || location.pathname.split("/").pop() || "index.html").slice(0, 100),
      // Tela de toque = celular/tablet; largura não serve (janela estreita no computador).
      dispositivo: matchMedia("(pointer: coarse)").matches ? "celular" : "computador",
      instalado,
    };
    if (campos.texto.length < 3) { texto.focus(); return; }
    if (isca.value) { form.reset(); explicar(); mostrar("Obrigado! Sua sugestão foi enviada.", true); return; }
    if (enviadas() >= LIMITE_SESSAO) {
      mostrar("Você já enviou várias mensagens agora. Obrigado! Para mandar mais, volte mais tarde.", false); return;
    }
    enviar.disabled = true; enviar.textContent = "Enviando…";
    const identificada = d.get("modo") === "identificada";
    if (identificada && !temConta()) { explicar(); mostrar("Entre na sua conta para receber resposta ou escolha Anônima.", false); return; }
    const tentar = async () => (await import(MODULO_FIREBASE)).enviarSugestao(campos, { identificada });
    try {
      try { await tentar(); }
      catch (e) {  // uma nova tentativa, depois de um instante, antes de mostrar erro
        console.warn("Radar: falha ao enviar sugestão; tentando de novo.", e);
        await new Promise(r => setTimeout(r, 1500));
        await tentar();
      }
      contarEnvio();
      form.reset(); contador.textContent = "0/2000";
      explicar();
      mostrar(identificada ? "Obrigado! Sua sugestão foi enviada. A resposta vai aparecer em Minha conta, Minhas sugestões."
                           : "Obrigado! Sua sugestão foi enviada.", true);
    } catch (e) {
      console.warn("Radar: sugestão não enviada.", e);
      if (e && e.code === "radar/sem-login") { mostrar("Entre na sua conta para receber resposta ou escolha Anônima.", false); return; }
      mostrar(navigator.onLine === false ? "Sem conexão. Tente de novo quando estiver on-line."
                                         : "Não foi possível enviar agora. Tente de novo em instantes.", false);
    } finally {
      enviar.disabled = false; enviar.textContent = "Enviar sugestão";
    }
  });
})();
