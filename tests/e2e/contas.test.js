// Teste de ponta a ponta das contas contra os EMULADORES do Firebase (Auth e
// Firestore, com o firestore.rules do repositório). Nada vai para o projeto real.
//
// Rodar a partir de tests/ (precisa de Java, para o emulador do Firestore):
//   npm install && npx playwright install chromium
//   npm run e2e
// (o script sobe os emuladores com o projeto de demonstração "demo-radar").
"use strict";
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const PORTA = 8771, SITE = `http://127.0.0.1:${PORTA}/`;
const PROJETO = "demo-radar", AUTH = "http://127.0.0.1:9099", FS = "http://127.0.0.1:8080";
const DOCS_FS = `${FS}/v1/projects/${PROJETO}/databases/(default)/documents`;
const DONO = { Authorization: "Bearer owner" };  // emulador: acesso de administrador, ignora as regras
let falhas = 0;
const ok = (cond, msg) => { console.log((cond ? "ok   - " : "FALHA - ") + msg); if (!cond) falhas++; };

const configJs = (versao = "2026-11-30") => `window.RADAR_CONTA = {
  firebase: { apiKey: "chave-de-teste", authDomain: "${PROJETO}.firebaseapp.com", projectId: "${PROJETO}",
              storageBucket: "", messagingSenderId: "1", appId: "1:1:web:1" },
  controlador: { nome: "Pessoa Responsável", email: "contato@exemplo.invalid" },
  versaoTermos: "${versao}",
  emuladores: { auth: "${AUTH}", firestoreHost: "127.0.0.1", firestorePorta: 8080 },
};`;

// ---------------------------------------------- consultas de administrador
async function api(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, headers: { ...DONO, "Content-Type": "application/json", ...(opcoes.headers || {}) } });
  const t = await r.text();
  return { status: r.status, json: t ? JSON.parse(t) : null };
}
const limparTudo = () => Promise.all([
  api(`${FS}/emulator/v1/projects/${PROJETO}/databases/(default)/documents`, { method: "DELETE" }),
  api(`${AUTH}/emulator/v1/projects/${PROJETO}/accounts`, { method: "DELETE" })]);
async function usuarios() {
  const r = await api(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJETO}/accounts:query`, { method: "POST", body: "{}" });
  return r.json.userInfo || [];
}
async function perfil(uid) {
  const r = await api(`${DOCS_FS}/perfis/${uid}`);
  return r.status === 200 ? r.json.fields : null;
}
async function favoritos(uid) {
  const r = await api(`${DOCS_FS}/perfis/${uid}/favoritos`);
  return (r.json && r.json.documents || []).map(d => d.name.split("/").pop());
}
async function favorito(uid, id) {
  const r = await api(`${DOCS_FS}/perfis/${uid}/favoritos/${id}`);
  return r.status === 200 ? r.json.fields : null;
}
async function sugestoes() {
  const r = await api(`${DOCS_FS}/sugestoes`);
  return (r.json && r.json.documents || []).map(d => d.fields);
}
async function colecao(caminho) {
  const r = await api(`${DOCS_FS}/${caminho}`);
  return (r.json && r.json.documents || []).map(d => ({ id: d.name.split("/").pop(), ...d.fields }));
}
// Segunda pessoa (com perfil e termos aceitos), criada direto nos emuladores.
async function outraPessoa(email, senha) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=chave-de-teste`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: senha, returnSecureToken: true }) });
  const { localId } = await r.json(), agora = new Date().toISOString();
  await api(`${DOCS_FS}/perfis/${localId}`, { method: "PATCH", body: JSON.stringify({ fields: {
    areas: { arrayValue: {} }, tipos: { arrayValue: {} }, frequencia: { stringValue: "semanal" }, canais: { arrayValue: {} },
    quer_newsletter: { booleanValue: false }, newsletter_em: { nullValue: null }, termos_versao: { stringValue: "2026-11-30" },
    consentimento_em: { timestampValue: agora }, atualizado_em: { timestampValue: agora } } }) });
  return localId;
}
async function codigos(tipo, email) {
  const r = await api(`${AUTH}/emulator/v1/projects/${PROJETO}/oobCodes`);
  return (r.json.oobCodes || []).filter(c => c.requestType === tipo && (!email || c.email === email));
}
// Monta o endereço que o e-mail de entrada abriria (o continueUrl com o código).
function linkDeEntrada(c) {
  const u = new URL(c.oobLink), destino = new URL(u.searchParams.get("continueUrl"));
  for (const k of ["mode", "oobCode", "apiKey", "lang"]) if (u.searchParams.get(k)) destino.searchParams.set(k, u.searchParams.get(k));
  return destino.href;
}
function valor(f) {
  if (!f) return undefined;
  if ("nullValue" in f) return null;
  if (f.arrayValue) return (f.arrayValue.values || []).map(v => v.stringValue);
  if ("integerValue" in f) return Number(f.integerValue);
  return f.stringValue ?? f.booleanValue ?? f.timestampValue;
}

async function contexto(navegador, { config, largura = 380 } = {}) {
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 860 }, acceptDownloads: true, serviceWorkers: "block" });
  if (config) await ctx.route("**/conta-config.js", r => r.fulfill({ contentType: "text/javascript", body: config }));
  const erros = [];
  ctx.on("page", p => {
    p.on("pageerror", e => erros.push(e.message));
    // "Could not reach Cloud Firestore backend" é aviso do SDK quando o emulador demora
    // mais de 10 s para responder (máquina lenta), não erro do site.
    p.on("console", m => { if (m.type() === "error" && !/status of 4\d\d|Failed to load resource|Could not reach Cloud Firestore backend/.test(m.text())) erros.push(m.text()); });
  });
  ctx.erros = erros;
  return ctx;
}
const espera = (p, texto) => p.waitForSelector(`text=${texto}`, { timeout: 10000 }).then(() => true, () => false);

(async () => {
  const docs = path.resolve(__dirname, "../../docs");
  const servidor = spawn("python3", ["-m", "http.server", String(PORTA), "--bind", "127.0.0.1"], { cwd: docs, stdio: "ignore" });
  await new Promise(r => setTimeout(r, 800));
  if (servidor.exitCode !== null) {
    // Outro processo na porta (por exemplo, um teste anterior interrompido) serviria
    // outra cópia do site e não pararia no teste sem internet.
    console.log(`FALHA - o servidor de teste não subiu; a porta ${PORTA} está ocupada por outro processo.`);
    process.exit(1);
  }
  const navegador = await chromium.launch();
  // O aviso de boas-vindas (js/sugestao.js) abre por cima de tudo na primeira
  // visita. Nos testes ele já vem aceito, salvo em contextos com { comAviso: true }.
  const novoContexto = navegador.newContext.bind(navegador);
  navegador.newContext = async (opcoes = {}) => {
    const { comAviso, ...resto } = opcoes;
    const c = await novoContexto(resto);
    if (!comAviso) await c.addInitScript(() => {
      try { sessionStorage.setItem("radar-aviso-extensao", "1"); localStorage.setItem("radar-ok-privacidade", "2026-12-28"); } catch (e) { /* ok */ }
    });
    return c;
  };
  const dados = JSON.parse(fs.readFileSync(path.join(docs, "dados.json"), "utf8"));
  // Só itens ainda abertos hoje: o site esconde os de prazo vencido (dados.json é de ontem até o robô rodar).
  const hojeIso = new Date().toLocaleDateString("sv-SE");
  const abertos = dados.itens.filter(i => !i.prazo || i.prazo >= hojeIso);
  const umId = abertos[0].id, outroId = abertos[1].id;
  await limparTudo();
  try {
    // ------------------------------------------------- 1. sem configuração
    // (apiKey vazia; independe do docs/conta-config.js real, que já está preenchido)
    {
      const ctx = await contexto(navegador, { config: configJs().replace('apiKey: "chave-de-teste"', 'apiKey: ""') });
      const p = await ctx.newPage();
      const sdk = [];
      p.on("request", r => { if (/vendor\/firebase|googleapis/.test(r.url())) sdk.push(r.url()); });
      await p.goto(SITE); await p.waitForTimeout(700);
      ok(await p.isHidden("#acao-conta"), "sem configuração: index não mostra Entrar");
      ok(await p.isHidden("#aba-salvos") && await p.isHidden("#aba-perfil"), "sem configuração: abas Salvos e Perfil escondidas");
      ok(await p.locator(".cartao").count() > 0, "sem configuração: lista funciona");
      await p.goto(SITE + "entrar.html");
      ok(await espera(p, "Contas ainda não disponíveis"), "sem configuração: entrar.html avisa que contas não estão ativas");
      await p.goto(SITE + "cadastro.html");
      ok(await espera(p, "Contas ainda não disponíveis"), "sem configuração: cadastro.html também");
      await p.goto(SITE + "oportunidade.html?id=" + umId); await p.waitForSelector("#op-titulo"); await p.waitForTimeout(300);
      ok(await p.locator("#lugar-favorito *").count() === 0, "sem configuração: oportunidade sem favoritar");
      await p.goto(SITE); await p.click("#dar-sugestao");
      ok(await p.isVisible(".dialogo-sugestao") && await p.isDisabled(".dialogo-sugestao button[type=submit]") &&
         await p.isVisible("text=O envio de sugestões ainda não está disponível."), "sem configuração: sugestão avisa que o envio não está disponível");
      await p.click(".dialogo-sugestao button:has-text('Fechar')");
      ok(sdk.length === 0, "sem configuração: o SDK do Firebase nunca é baixado " + JSON.stringify(sdk));
      await p.goto(SITE + "privacidade.html");
      ok(await p.isVisible("text=As contas ainda não estão ativas."), "sem configuração: política avisa que não há coleta");
      // cartão em 380px: prazo abaixo do título; aba Calendário abre a página
      await p.goto(SITE); await p.waitForSelector(".cartao");
      ok(await p.evaluate(() => { const c = document.querySelector(".cartao");
        return c.querySelector(".prazo").getBoundingClientRect().top >= c.querySelector("h3").getBoundingClientRect().bottom - 2; }),
         "cartão 380px: selo de prazo abaixo do título");
      await p.click('.abas a:has-text("Calendário")'); await p.waitForSelector("#lista-prazos li");
      ok(p.url().endsWith("calendario.html") && (await p.getAttribute("#webcal", "href")).startsWith("webcal://"),
         "calendário: a aba abre a página, com assinatura webcal e lista de prazos");
      // filtros novos: tipos sem itens "em breve", alcance relativo ao estado, idioma
      await p.goto(SITE); await p.waitForSelector(".cartao");
      ok(await p.evaluate(() => ["estagio", "emprego"].every(t => {
           const c = document.querySelector(`#tipos input[value="${t}"]`);
           return c && c.disabled && c.closest("label").textContent.includes("em breve"); })),
         "filtros: Estágios e Empregos sem itens aparecem desabilitados com \"em breve\"");
      ok((await p.$$eval("#idiomas input", l => l.map(c => c.value))).join() === "pt,en,es,outro", "filtros: Idioma com 4 opções");
      const so = async (uf, alcances) => {
        await p.selectOption("#meu-uf", uf);
        for (const c of await p.$$("#alcances input")) {
          const v = await c.getAttribute("value");
          if (alcances.includes(v) !== await c.isChecked()) await c.click();
        }
        return p.$$eval(".cartao", l => l.map(li => li.querySelector(".orgao, .fonte")?.textContent || li.textContent));
      };
      await p.click("#abrir-filtros");
      const daqui = await so("AL", ["estadual"]);
      ok(daqui.length > 0 && daqui.every(t => /UFAL|FAPEAL/.test(t)), "alcance: AL + Estadual mostra só fontes de Alagoas " + daqui.length);
      ok(await p.locator(".etq-alcance", { hasText: "Estadual (AL)" }).count() > 0, "alcance: cartão mostra \"Estadual (AL)\"");
      const vizinho = await so("SE", ["regional"]);
      ok(daqui.every(t => vizinho.includes(t)) && vizinho.every(t => !/UFAL|FAPEAL/.test(t) || daqui.includes(t)),
         "alcance: SE + Regional mostra os itens de Alagoas (mesma região)");
      const longe = await so("SP", ["estadual", "regional"]);
      ok(longe.every(t => !/UFAL|FAPEAL/.test(t)), "alcance: SP + Estadual/Regional não mostra itens de Alagoas");
      // As duas guias (com prazo e sem prazo) juntas, pelos contadores
      const nasGuias = () => p.evaluate(() => ["n-prazo", "n-sem-prazo"]
        .reduce((s, id) => s + parseInt(document.getElementById(id).textContent.replace(/\D/g, ""), 10), 0));
      await so("SP", ["estadual", "regional", "nacional", "internacional"]);
      // Itens com prazo vencido não aparecem (o arquivo de teste envelhece com os dias).
      const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
      const vigentes = dados.itens.filter(i => !i.prazo || i.prazo >= hojeSP);
      ok(await nasGuias() === vigentes.length,
         "alcance: com todos marcados, aparece tudo (inclusive estadual de outra região)");
      ok(await p.evaluate(() => localStorage.getItem("radar-uf")) === '"SP"', "alcance: Meu estado fica guardado no aparelho");
      await so("", ["internacional"]);
      const inter = await nasGuias();
      ok(inter === vigentes.filter(i => i.alcance === "internacional").length && inter > 0,
         "alcance: só Internacional mostra os itens internacionais");
      await p.click("#limpar"); await p.keyboard.press("Escape");
      // Filtro "Para quem" e boletim da semana (páginas abertas, sem conta)
      await p.goto(SITE); await p.waitForSelector(".cartao");
      ok(await p.locator("#publicos input").count() === 9, "filtros: \"Para quem\" com 9 públicos");
      // Guias: "Com prazo" só com prazo; "Fluxo contínuo e sem prazo" com o aviso para conferir no edital
      const semPrazoN = dados.itens.filter(i => !i.prazo).length;
      ok(await p.$$eval(".cartao .prazo", l => l.every(e => !e.classList.contains("prazo-sem")))
         && await p.isHidden("#aviso-sem-prazo"), "guias: Com prazo não mostra item sem prazo");
      await p.click("#guia-sem-prazo");
      ok(await p.locator(".cartao").count() === semPrazoN && await p.isVisible("#aviso-sem-prazo")
         && await p.getAttribute("#guia-sem-prazo", "aria-selected") === "true", "guias: Fluxo contínuo e sem prazo com o aviso");
      await p.reload(); await p.waitForSelector("#guia-sem-prazo[aria-selected=true]");
      ok(true, "guias: a guia escolhida fica guardada");
      await p.click("#guia-prazo");
      await p.goto(SITE + "boletim.html?publico=graduacao"); await p.waitForSelector("#titulo-boletim");
      ok(await p.inputValue("#boletim-publico") === "graduacao" && (await p.textContent("#boletim")).includes("Prazos nos próximos 21 dias")
         && (await p.getAttribute("#whatsapp", "href")).startsWith("https://wa.me/?text="), "boletim: recorte pelo endereço, seções e texto para WhatsApp");
      await p.selectOption("#boletim-publico", "");
      ok(!p.url().includes("publico="), "boletim: trocar o recorte atualiza o endereço");
      // Fontes oficiais: tabela a partir de fontes.json (aqui, um arquivo de exemplo)
      await p.route("**/fontes.json", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({
        gerado_em: "2026-12-04T09:00:00+00:00", fontes: [
          { nome: "Fonte OK", pagina: "https://ok.invalid/editais", coleta: "RSS", lida_em: "2026-12-04T09:00:00+00:00", analisados: 10, abertos: 3, status: "ok", erro: null, falhas_seguidas: 0 },
          { nome: "Fonte Bloqueada", pagina: "javascript:alert(1)", coleta: "HTML", lida_em: "2026-12-04T09:00:00+00:00", analisados: 0, abertos: 0, status: "erro", erro: "HTTP 403", falhas_seguidas: 2 },
          { nome: "Fonte Desligada", pagina: "https://off.invalid/", coleta: "API", lida_em: null, analisados: null, abertos: 0, status: "desativada", erro: "Erro de certificado", falhas_seguidas: 0 }] }) }));
      await p.goto(SITE + "fontes.html"); await p.waitForSelector(".tabela-fontes tbody th");
      const linhasF = await p.$$eval(".tabela-fontes tbody tr", l => l.map(tr => tr.textContent));
      ok(linhasF.length === 3 && linhasF[0].includes("Fonte Bloqueada") && linhasF[0].includes("HTTP 403 (2 leituras seguidas)")
         && (await p.textContent("#resumo-fontes")).includes("3 fontes cadastradas"), "fontes: tabela com erro primeiro e resumo");
      ok(await p.locator('.tabela-fontes a[href^="javascript"]').count() === 0 &&
         await p.getAttribute('a:has-text("Fonte OK")', "href") === "https://ok.invalid/editais", "fontes: link oficial só http/https");
      await p.unroute("**/fontes.json");
      // Ficha do edital e prazo prorrogado (dados.json interceptado com os campos que o robô grava)
      {
        const alvo = abertos.find(i => i.prazo && i.prazo > hojeIso);
        const era = "2026-01-05";
        await p.route("**/dados.json", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({
          ...dados, itens: dados.itens.map(i => i.id !== alvo.id ? i : { ...i, tipo: "bolsa",
            ficha: { taxa: "R$ 80,00", isencao: true, duracao: "até 24 meses" }, prazos_anteriores: [{ prazo: era, ate: "2026-01-04" }] }) }) }));
        await p.goto(SITE + "oportunidade.html?id=" + encodeURIComponent(alvo.id)); await p.waitForSelector("#historico-prazo");
        const hist = await p.textContent("#historico-prazo");
        ok(hist.startsWith("Prazo prorrogado. Antes era 5 de jan. de 2026, e passou para") && hist.includes("vista pelo Radar em 4 de jan. de 2026"),
           "oportunidade: histórico do prazo prorrogado");
        ok((await p.textContent("#ficha-edital")).includes("Taxa de R$ 80,00, com previsão de isenção. Duração de até 24 meses.") &&
           (await p.textContent(".resumo-rapido")).includes("Taxa"), "oportunidade: ficha do edital (taxa, isenção e duração)");
        await p.goto(SITE + "?q=" + encodeURIComponent(alvo.titulo.slice(0, 30))); await p.waitForTimeout(1200);
        ok(await p.locator(`.cartao[data-id="${alvo.id}"] .etq-prorrogado`).count() === 1, "index: etiqueta \"Prazo prorrogado\" no cartão");
        await p.unroute("**/dados.json");
      }
      await p.goto(SITE); await p.waitForSelector(".cartao");
      ok((await p.textContent("#atualizado-topo")).startsWith("Última atualização") && await p.isVisible('#atualizado-topo a[href="fontes.html"]')
         && await p.isVisible('.rodape a[href="fontes.html"]'), "fontes: link no topo e no rodapé");
      // Onde publicar: busca no Qualis e guia de SI (página aberta, sem conta)
      await p.goto(SITE + "publicar.html?area=sistemas-de-informacao"); await p.waitForSelector("text=revistas classificadas em Computação");
      ok(await p.locator("#qualis-lista li").count() === 0, "onde publicar: sem busca, não despeja a lista inteira da área");
      await p.fill("#qualis-busca", "1984-2902"); await p.waitForTimeout(500);
      ok((await p.textContent("#qualis-lista")).includes("iSys: Revista Brasileira de Sistemas de Informação") &&
         (await p.textContent("#qualis-lista")).includes("A4"), "onde publicar: busca por ISSN acha a iSys (A4 em Computação)");
      await p.selectOption("#qualis-area", "biologia"); await p.fill("#qualis-busca", ""); await p.selectOption("#qualis-estrato", "A1");
      await p.waitForTimeout(1500);
      ok(/revista\(s\) em Biodiversidade; Ciências Biológicas I; Ciências Biológicas II; Ciências Biológicas III/.test(await p.textContent("#qualis-total")),
         "onde publicar: Biologia junta as 4 áreas de avaliação da CAPES");
      ok((await p.textContent("#guia-si")).includes("Curadoria: Prof. Valber Santos") && await p.locator("#guia-si details").count() === 7,
         "onde publicar: guia de SI com curadoria e as 7 seções");
      await p.selectOption("#guia-tipo", { label: "Software livre ou ferramenta aberta" });
      ok((await p.textContent("#guia-si")).includes("Journal of Open Source Software"), "onde publicar: revistas por tipo de trabalho");
      ok(ctx.erros.length === 0, "sem configuração: sem erros no console " + JSON.stringify(ctx.erros));
      await ctx.close();
    }

    // ------------------------------------- 1b. sem o arquivo conta-config.js
    {
      const ctx = await navegador.newContext({ serviceWorkers: "block" });
      await ctx.route("**/conta-config.js", r => r.fulfill({ status: 404, body: "" }));
      const p = await ctx.newPage(); const erros = [];
      p.on("pageerror", e => erros.push(e.message));
      await p.goto(SITE); await p.waitForTimeout(600);
      ok(await p.isHidden("#acao-conta") && await p.locator(".cartao").count() > 0, "sem conta-config.js: site funciona sem contas");
      await p.goto(SITE + "entrar.html");
      ok(await espera(p, "Contas ainda não disponíveis") && erros.length === 0, "sem conta-config.js: páginas de conta avisam, sem erros " + JSON.stringify(erros));
      await ctx.close();
    }

    // ------------------------------------------------- 2. fluxo completo
    const ctx = await contexto(navegador, { config: configJs() });
    // dados.json com alterado_em controlado pelo teste (simula o robô registrando mudança)
    const alterado = {};
    await ctx.route("**/dados.json", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({
      ...dados, itens: dados.itens.map(i => alterado[i.id] ? { ...i, alterado_em: alterado[i.id] } : i) }) }));
    const p = await ctx.newPage();
    p.on("dialog", d => d.accept());
    await p.goto(SITE); await p.waitForSelector("#acao-conta:not([hidden])");
    ok(await p.textContent("#acao-conta-rotulo") === "Entrar", "com configuração: index mostra Entrar");

    // sugestão anônima, sem conta (botão no rodapé; a faixa "Versão de testes" saiu)
    ok(await p.locator(".faixa-testes").count() === 0 && !(await p.textContent("body")).includes("Versão de testes"), "sem faixa \"Versão de testes\"");
    ok(await p.locator(".rodape #dar-sugestao").count() === 1 && await p.locator(".rodape a[href$='ideias.html']").count() >= 1,
       "rodapé: Dar sugestão e Mural de ideias");
    await p.click("#dar-sugestao");
    await p.click(".dialogo-sugestao button[type=submit]");
    ok((await sugestoes()).length === 0 && await p.locator(".dialogo-sugestao .erro-campo, .dialogo-sugestao :invalid").count() > 0,
       "sugestão: sem assunto e texto não envia");
    ok(await p.locator(".dialogo-sugestao .erro-campo", { hasText: "Escolha uma opção." }).count() === 1,
       "sugestão: \"Escolha uma opção.\" aparece uma vez só, abaixo do grupo");
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "Ideia" }).click();
    await p.waitForTimeout(150);
    ok(await p.locator(".dialogo-sugestao .erro-campo", { hasText: "Escolha uma opção." }).count() === 0,
       "sugestão: a mensagem some ao escolher uma opção");
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "4" }).click();
    ok(await p.evaluate(() => new Set([...document.querySelectorAll(".notas .chip-check")].map(l => Math.round(l.getBoundingClientRect().top))).size === 1),
       "sugestão: notas de 1 a 5 numa linha só no celular");
    await p.fill("#sugestao-texto", "Queria filtrar por curso de Penedo.");
    await p.click(".dialogo-sugestao button[type=submit]");
    ok(await espera(p, "Obrigado! Sua sugestão foi enviada."), "sugestão: confirma o envio");
    const [sg] = await sugestoes();
    ok(sg && valor(sg.tipo) === "ideia" && Number(sg.nota.integerValue) === 4 && valor(sg.texto) === "Queria filtrar por curso de Penedo." &&
       valor(sg.pagina) === "index.html" && valor(sg.dispositivo) === "computador" && !!valor(sg.criado_em) &&
       Object.keys(sg).every(k => ["tipo", "texto", "nota", "pagina", "dispositivo", "instalado", "versao", "criado_em"].includes(k)),
       "sugestão: gravada anônima (sem uid nem e-mail), com nota, página e aparelho");
    // campo-isca: robô que preenche o campo invisível recebe "enviado" e nada é gravado
    const antesIsca = (await sugestoes()).length;
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "Outro" }).click();
    await p.fill("#sugestao-texto", "Mensagem de robô.");
    await p.evaluate(() => { document.querySelector(".dialogo-sugestao input[name=site]").value = "http://spam.invalid"; });
    await p.click(".dialogo-sugestao button[type=submit]");
    ok(await espera(p, "Obrigado! Sua sugestão foi enviada.") && (await sugestoes()).length === antesIsca, "sugestão: campo-isca não grava");
    ok(await p.evaluate(() => { const r = document.querySelector(".dialogo-sugestao input[name=site]").getBoundingClientRect(); return r.right < 0; }) &&
       await p.getAttribute(".dialogo-sugestao input[name=site]", "tabindex") === "-1", "sugestão: campo-isca fora da tela e fora do Tab");
    // limite por sessão (protege a cota gratuita do Firebase)
    await p.evaluate(() => sessionStorage.setItem("radar-sugestoes-enviadas", "5"));
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "Ideia" }).click();
    await p.fill("#sugestao-texto", "Mais uma ideia.");
    await p.click(".dialogo-sugestao button[type=submit]");
    ok(await espera(p, "Você já enviou várias mensagens agora") && (await sugestoes()).length === antesIsca, "sugestão: limite de 5 envios por sessão");
    await p.evaluate(() => sessionStorage.removeItem("radar-sugestoes-enviadas"));
    await p.click(".dialogo-sugestao button:has-text('Fechar')");
    ok(await p.isChecked(".dialogo-sugestao input[name=modo][value=anonima]"), "sugestão: anônima é o padrão");

    // tema: claro, escuro ou automático, guardado no aparelho
    await p.selectOption("#escolha-tema", "escuro");
    ok(await p.evaluate(() => document.documentElement.dataset.tema === "escuro" &&
       getComputedStyle(document.body).backgroundColor === "rgb(15, 22, 32)"), "tema: escolher Escuro muda as cores");
    ok(await p.evaluate(() => [...document.querySelectorAll("picture source")].every(s => s.media === "all")), "tema: brasão da Ufal na versão para fundo escuro");
    await p.selectOption("#escolha-tema", "claro"); await p.waitForTimeout(300);
    ok(await p.evaluate(() => [...document.querySelectorAll("picture img")].every(i => /-cor\.png$/.test(i.currentSrc))),
       "tema: voltar ao Claro sem recarregar traz o brasão colorido de volta");
    await p.selectOption("#escolha-tema", "escuro");
    await p.reload(); await p.waitForSelector("#escolha-tema");
    ok(await p.evaluate(() => document.documentElement.dataset.tema === "escuro") && await p.inputValue("#escolha-tema") === "escuro",
       "tema: a escolha continua depois de recarregar");
    await p.selectOption("#escolha-tema", "auto");
    ok(await p.evaluate(() => !document.documentElement.dataset.tema && localStorage.getItem("radar-tema") === null), "tema: Automático volta a seguir o aparelho");
    // requisitos em uma linha nos cartões (para quem, taxa, duração)
    await p.waitForSelector("#lista li");
    ok(await p.locator("#lista .requisitos").count() > 0 &&
       /^Requisitos (Para |.)/.test(await p.textContent("#lista .requisitos >> nth=0")), "lista: cartões mostram a linha de requisitos");

    // entrar: asterisco na mesma linha do rótulo e validação sem balão do navegador
    await p.goto(SITE + "entrar.html"); await p.waitForSelector("#email");
    ok(await p.evaluate(() => [...document.querySelectorAll("label.campo > span:first-child")].slice(0, 2).every(s =>
         Math.abs(s.querySelector(".obrigatorio").getBoundingClientRect().top - s.getBoundingClientRect().top) < 4)),
       "entrar: asterisco de obrigatório na mesma linha do rótulo");
    await p.click("#botao-entrar");
    ok((await p.$$eval(".erro-campo", l => l.length)) === 2 && await p.getAttribute("#email", "aria-invalid") === "true" &&
       await p.evaluate(() => document.activeElement.id) === "email", "entrar: erros fixos abaixo dos campos, com foco no primeiro");

    // cadastro
    await p.goto(SITE + "cadastro.html"); await p.waitForSelector("input[name=area]", { state: "attached" });
    ok(await p.locator(".areas-agrupadas details.grupo-areas").count() === 9 && await p.locator(".areas-agrupadas input[name=area]").count() === 49,
       "cadastro: 49 áreas em 9 grandes áreas recolhidas");
    ok(await p.locator("input[name=quer_newsletter]").count() === 0 && await p.isVisible("text=18 anos ou mais"),
       "cadastro: sem newsletter e com o aviso de 18 anos");
    ok(await p.locator("#grupo-vinculos input[value=estudante-medio-tecnico]").count() === 0,
       "cadastro: sem a opção ensino médio (conta só para 18+)");
    await p.fill("input[name=email]", "Pessoa@Exemplo.invalid");
    await p.fill("#senha", "segredo123"); await p.fill("#confirmar", "outra1234");
    await p.click("#botao-criar"); await p.waitForTimeout(500);
    ok((await usuarios()).length === 0, "cadastro: senhas diferentes e termos desmarcados não criam conta");
    await p.fill("#confirmar", "segredo123");
    await p.click(".areas-agrupadas summary:has-text('Ciências Sociais Aplicadas')");
    await p.locator("label.chip-check", { hasText: "Economia" }).click();
    ok((await p.textContent(".areas-agrupadas summary:has-text('Ciências Sociais Aplicadas') .conta-areas")) === "1 marcada",
       "cadastro: o grupo mostra quantas áreas estão marcadas");
    await p.locator("label.chip-check", { hasText: "Bolsas" }).click();
    await p.check("input[name=termos]");
    await p.click("#botao-criar"); await p.waitForTimeout(400);
    ok((await usuarios()).length === 0 && await p.getAttribute("#grupo-vinculos input", "aria-invalid") === "true" &&
       (await p.textContent("#grupo-vinculos + .erro-campo")).includes("Escolha ao menos uma opção") &&
       await p.getAttribute("#uf", "aria-invalid") === "true",
       "cadastro: \"Você é\" e \"Seu estado\" são obrigatórios, com aviso abaixo do grupo");
    ok(await p.locator("#grupo-vinculos label", { hasText: "Prefiro não informar" }).count() === 1 &&
       await p.locator("#uf option", { hasText: "Prefiro não informar" }).count() === 1,
       "cadastro: os dois têm \"Prefiro não informar\"");
    // mais de uma opção; "Prefiro não informar" desmarca as outras e vice-versa
    const vinc = t => p.locator("#grupo-vinculos label.chip-check", { hasText: t });
    await vinc("Prefiro não informar").click(); await vinc("Docente").click();
    ok(!(await p.isChecked("#grupo-vinculos input[value=nao-informado]")), "cadastro: marcar um vínculo desmarca \"Prefiro não informar\"");
    await vinc("Estudante de pós-graduação").click();
    ok((await p.$$eval("#grupo-vinculos input:checked", l => l.map(c => c.value))).join() === "estudante-pos,docente" &&
       await p.locator("#grupo-vinculos + .erro-campo").count() === 0, "cadastro: dá para ser mais de uma coisa (pós e docente)");
    await p.selectOption("#uf", "AL");
    // formação e perfis acadêmicos (opcionais), aceitando endereço ou identificador
    await p.selectOption("#titulacao", "mestrado");
    await p.fill("input[name=instituicao]", "Universidade Federal de Alagoas");
    await p.fill("#campo-orcid", "0000-0002-1825-0098");
    await p.click("#botao-criar"); await p.waitForTimeout(400);
    ok((await usuarios()).length === 0 && (await p.textContent("#campo-orcid ~ .erro-campo, .erro-campo")).includes("ORCID inválido"),
       "cadastro: ORCID com dígito verificador errado é recusado");
    await p.fill("#campo-orcid", "https://orcid.org/0000-0002-1825-0097");
    await p.fill("#campo-lattes", "http://lattes.cnpq.br/1234567890123456");
    await p.fill("#campo-linkedin", "https://www.linkedin.com/in/pessoa-teste/");
    await p.fill("#campo-pagina", "http://inseguro.exemplo.br");
    ok(await p.evaluate(() => !document.querySelector("#campo-pagina").checkValidity()), "cadastro: página pessoal recusa http://");
    await p.fill("#campo-pagina", "pessoa.exemplo.br/pesquisa");
    await p.fill("input[name=nome_exibicao]", "Pessoa");
    await p.check("input[name=termos]");
    await p.click("#botao-criar");
    await p.waitForURL(/personalizar\.html\?nova=1/);
    const [user] = await usuarios();
    ok(user && user.email === "pessoa@exemplo.invalid", "cadastro: conta criada no Authentication");
    const uid = user.localId;
    let pf = await perfil(uid);
    ok(valor(pf.vinculos).join() === "estudante-pos,docente" && valor(pf.titulacao) === "mestrado" &&
       valor(pf.instituicao) === "Universidade Federal de Alagoas" && valor(pf.orcid) === "0000-0002-1825-0097" &&
       valor(pf.lattes) === "1234567890123456" && valor(pf.linkedin) === "pessoa-teste" &&
       valor(pf.pagina) === "https://pessoa.exemplo.br/pesquisa",
       "cadastro: vínculos, titulação, instituição e identificadores ORCID/Lattes/LinkedIn normalizados");
    ok(pf && valor(pf.vinculo) === "estudante-pos" && valor(pf.uf) === "AL" && valor(pf.areas).join() === "economia" && valor(pf.tipos).join() === "bolsa" &&
       valor(pf.quer_newsletter) === false && valor(pf.newsletter_em) === null && valor(pf.termos_versao) === "2026-11-30" &&
       !!valor(pf.consentimento_em), "cadastro: perfil gravado com aceite datado e newsletter desligada");
    ok(!JSON.stringify(pf).includes("exemplo.invalid"), "cadastro: e-mail não vai para o Firestore");
    ok((await codigos("VERIFY_EMAIL", "pessoa@exemplo.invalid")).length === 1, "cadastro: e-mail de verificação enviado");
    ok(await espera(p, "Enviamos um e-mail para confirmar"), "cadastro: avisa sobre a verificação");

    // personalizar: sugestão pelo perfil (docente em AL), sem trocar os tipos já escolhidos no cadastro
    await p.waitForSelector("input[name=idioma]");
    const marcadosEm = nome => p.$$eval(`input[name=${nome}]:checked`, l => l.map(c => c.value).join());
    ok(await p.isVisible("text=Sugerimos estas opções pelo seu perfil. Altere o que quiser."), "personalizar: mostra o aviso da sugestão");
    ok(await marcadosEm("tipo") === "bolsa", "personalizar: tipos escolhidos no cadastro não são trocados pela sugestão");
    ok(await p.locator("label.chip-check:has(input[value=estagio]) .selo-em-breve").count() === 1 &&
       await p.isEnabled("input[name=tipo][value=estagio]"), "personalizar: Estágios com \"em breve\", mas dá para escolher");
    ok(await marcadosEm("alcance") === "estadual,regional,nacional,internacional" && await marcadosEm("idioma") === "pt,en",
       "personalizar: alcance e idioma vêm pré-marcados pela sugestão");
    await p.locator("label.chip-check", { hasText: "Inglês" }).click();
    ok(await marcadosEm("idioma") === "pt", "personalizar: dá para alterar a sugestão");
    await p.click("#restaurar-sugestao");
    ok(await marcadosEm("idioma") === "pt,en" && await marcadosEm("tipo") === "fomento,bolsa,pos-graduacao,evento,competicao,publicacao",
       "personalizar: Restaurar sugestão volta tipos, alcance e idioma sugeridos");
    await p.locator("label.chip-check", { hasText: "Direito" }).click();
    ok(await p.locator("input[name=frequencia], input[name=canal]").count() === 0, "personalizar: sem frequência e canais de e-mail");
    ok((await p.textContent("#contadores")).replace(/\s+/g, "").includes("2áreasdeinteresse"), "personalizar: contadores atualizam");
    await p.click("text=Salvar preferências");
    ok(await espera(p, "Preferências salvas"), "personalizar: confirma o salvamento");
    pf = await perfil(uid);
    ok(valor(pf.areas).sort().join() === "direito,economia" && valor(pf.frequencia) === "semanal" && valor(pf.canais).length === 0,
       "personalizar: preferências gravadas no Firestore");
    ok(valor(pf.tipos).join() === "fomento,bolsa,pos-graduacao,evento,competicao,publicacao" && valor(pf.alcances).length === 4 &&
       valor(pf.idiomas).join() === "pt,en" && valor(pf.sugestao_aplicada) === "3", "personalizar: alcance, idioma e versão da sugestão gravados");
    await p.reload(); await p.waitForSelector("input[name=idioma]");
    await p.locator("label.chip-check", { hasText: "Espanhol" }).click(); await p.click("text=Salvar preferências");
    await espera(p, "Preferências salvas");
    await p.reload(); await p.waitForSelector("input[name=idioma]");
    ok(await p.isHidden("#aviso-sugestao") && await marcadosEm("idioma") === "pt,en,es",
       "personalizar: depois de salvo, a sugestão não substitui as escolhas");
    await p.screenshot({ path: "/tmp/e2e-fb-personalizar.png", fullPage: true }).catch(() => {});

    // index: preferências e favoritos
    await p.goto(SITE); await p.waitForSelector(".estrela");
    ok((await p.$$eval("#areas input:checked", l => l.map(c => c.value).sort())).join() === "direito,economia", "index: preferências viram filtros");
    ok(await p.locator("#areas details.grupo-areas").count() === 9 &&
       (await p.textContent("#areas summary:has-text('Ciências Sociais Aplicadas') .conta-areas")) === "2 de 9" &&
       (await p.textContent("#areas summary:has-text('Ciências da Saúde') .conta-areas")) === "nenhuma",
       "index: áreas agrupadas pela grande área, com a contagem do que está marcado");
    ok(await p.inputValue("#meu-uf") === "AL" && (await p.$$eval("#idiomas input:checked", l => l.map(c => c.value))).join() === "pt,en,es",
       "index: estado e idiomas do perfil viram filtros");
    await p.click("#abrir-filtros");
    ok(await p.isVisible("#campo-favoritos"), "index: filtro Meus favoritos aparece logado");
    await p.click("#areas summary:has-text('Ciências da Saúde')");
    await p.click("#areas button[aria-label='Todas de Ciências da Saúde']");
    ok((await p.textContent("#areas summary:has-text('Ciências da Saúde') .conta-areas")) === "todas" &&
       await p.locator("#areas details:has(summary:has-text('Ciências da Saúde')) input:checked").count() === 7,
       "index: \"Todas\" marca as áreas da grande área");
    await p.screenshot({ path: "/tmp/e2e-fb-filtros-areas.png" }).catch(() => {});
    await p.click("#areas button[aria-label='Nenhuma de Ciências da Saúde']");
    ok((await p.textContent("#areas summary:has-text('Ciências da Saúde') .conta-areas")) === "nenhuma", "index: \"Nenhuma\" desmarca");
    await p.click("#limpar"); await p.keyboard.press("Escape");
    await p.locator(`.cartao[data-id="${umId}"] .estrela`).click(); await p.waitForTimeout(500);
    ok((await favoritos(uid)).includes(umId), "index: estrela grava favorito no Firestore");
    ok(await p.getAttribute(`.cartao[data-id="${umId}"] .estrela`, "aria-pressed") === "true", "index: estrela marcada");
    await p.goto(SITE + "?favoritos=1"); await p.waitForSelector(".estrela");
    ok(await p.locator(".cartao").count() === 1, "index: ?favoritos=1 mostra só os favoritos");
    await p.screenshot({ path: "/tmp/e2e-fb-index.png" }).catch(() => {});

    // oportunidade
    await p.goto(SITE + "oportunidade.html?id=" + outroId); await p.waitForSelector("#lugar-favorito button");
    await p.click("#lugar-favorito button"); await p.waitForTimeout(500);
    ok((await favoritos(uid)).length === 2, "oportunidade: salvar grava favorito");
    await p.click("#lugar-favorito button"); await p.waitForTimeout(500);
    ok((await favoritos(uid)).length === 1, "oportunidade: clicar de novo remove");
    ok(await p.isVisible("text=Antes de continuar") && await p.getAttribute("a:has-text('Acessar portal original')", "target") === "_blank",
       "oportunidade: Antes de continuar e portal original em nova aba");
    {
      const total = await p.locator("#checklist input[type=checkbox]").count();
      await p.check("#passo-edital");
      await p.fill("#passo-novo", "Pedir carta de recomendação"); await p.click("button:has-text('Incluir passo')");
      ok(await p.locator("#checklist li").count() === total + 1 &&
         (await p.textContent("#checklist-progresso")) === `1 de ${total + 1} passos feitos.`, "checklist: marca passo e inclui passo próprio");
      await p.reload(); await p.waitForSelector("#checklist li");
      const guardada = await p.evaluate(id => JSON.parse(localStorage.getItem("radar-lista:" + id)), outroId);
      ok(await p.isChecked("#passo-edital") && await p.isVisible("text=Pedir carta de recomendação") &&
         guardada.feitos.includes("edital") && guardada.proprios.length === 1, "checklist: guardada no aparelho e mantida ao recarregar");
      await p.click("#checklist button:has-text('Remover')"); await p.click("#checklist-limpar");
      ok(await p.locator("#checklist input:checked").count() === 0 && await p.locator("#checklist li").count() === total &&
         await p.evaluate(id => localStorage.getItem("radar-lista:" + id), outroId) === null, "checklist: remover e desmarcar limpam o aparelho");
    }
    const [ics] = await Promise.all([p.waitForEvent("download"), p.click("text=Outlook/Apple")]).catch(() => [null]);
    ok(ics && fs.readFileSync(await ics.path(), "utf8").includes("BEGIN:VEVENT"), "oportunidade: Outlook/Apple baixa o .ics do prazo");
    const hrefDe = t => p.getAttribute(`a:has-text("${t}")`, "href");
    ok((await hrefDe("Enviar no WhatsApp")).startsWith("https://wa.me/?text=") &&
       decodeURIComponent(await hrefDe("Enviar no WhatsApp")).includes("oportunidade.html?id=" + outroId) &&
       /action=TEMPLATE&text=.*&dates=\d{8}\/\d{8}/.test(await hrefDe("Google Agenda")) &&
       await p.isVisible("#avisar-erro") && await p.locator("a[href*='issues/new']").count() === 0 &&
       await p.isVisible("button:has-text('Copiar link')"), "oportunidade: WhatsApp, Google Agenda, copiar link e avisar erro (anônimo)");
    ok(await p.isVisible("#verificacao") && /fonte .+ (em \d|não é mais lida)/.test(await p.textContent("#verificacao")) &&
       await p.locator("#verificacao a[href='fontes.html']").count() === 1, "oportunidade: última leitura da fonte, com link para a situação das fontes");
    await p.click("#avisar-erro");
    ok(await p.textContent("#sugestao-titulo") === "Avisar erro nesta oportunidade" &&
       await p.isChecked(".dialogo-sugestao input[name=tipo][value=problema]") &&
       await p.evaluate(() => document.activeElement.id) === "sugestao-texto", "avisar erro: abre como Problema, com foco no texto");
    await p.fill("#sugestao-texto", "O prazo mudou para outro dia.");
    await p.click(".dialogo-sugestao button[type=submit]");
    ok(await espera(p, "Obrigado! Sua sugestão foi enviada."), "avisar erro: confirma o envio");
    const erroItem = (await sugestoes()).find(s => valor(s.pagina) === "oportunidade.html?id=" + outroId);
    ok(erroItem && valor(erroItem.tipo) === "problema" && valor(erroItem.texto) === "O prazo mudou para outro dia.",
       "avisar erro: gravado anônimo, com o id da oportunidade");
    await p.click(".dialogo-sugestao button:has-text('Fechar')");

    // acompanhar: liga em uma oportunidade não salva (cria o favorito já acompanhando)
    await p.goto(SITE + "oportunidade.html?id=" + outroId); await p.waitForSelector("#acompanhar");
    await p.check("#acompanhar"); await p.waitForTimeout(600);
    let fv = await favorito(uid, outroId);
    ok(fv && valor(fv.acompanhar) === true && !!valor(fv.visto_em) && !!valor(fv.criado_em), "acompanhar: favorito com acompanhar e visto_em");
    ok(await p.getAttribute("#lugar-favorito button", "aria-pressed") === "true", "acompanhar: também marca como salvo");
    await p.waitForTimeout(1200);
    alterado[outroId] = new Date().toISOString();  // o robô registrou mudança de prazo depois da visita
    await p.goto(SITE); await p.waitForSelector("#acompanhando:not([hidden]) li");
    const sec = await p.textContent("#acompanhando");
    const it2 = dados.itens.find(i => i.id === outroId);
    ok(sec.includes("Acompanhando") && sec.includes(it2.titulo.slice(0, 30)) && /Faltam \d+ dias|Termina|Prazo não informado/.test(sec),
       "index: seção Acompanhando no topo com contagem");
    ok(sec.includes("Mudou desde a sua última visita") && await p.locator(`.cartao[data-id="${outroId}"] .selo-mudou`).count() === 1,
       "index: \"Mudou desde a sua última visita\" na seção e no cartão");
    ok(await p.locator(`.cartao[data-id="${umId}"] .selo-mudou`).count() === 0, "index: favorito sem mudança não tem selo");
    await p.goto(SITE + "oportunidade.html?id=" + outroId); await p.waitForSelector("#acompanhar");
    ok(await p.isVisible(".selo-mudou") && await p.isChecked("#acompanhar") && await p.getAttribute("#acompanhar", "aria-checked") === "true",
       "oportunidade: mostra o selo e o Acompanhar ligado (aria-checked)");
    await p.waitForTimeout(800);
    await p.reload(); await p.waitForSelector("#acompanhar"); await p.waitForTimeout(400);
    ok(await p.locator(".selo-mudou").count() === 0, "oportunidade: depois de visto, o selo some");
    await p.goto(SITE + "conta.html?aba=acompanhando"); await p.waitForSelector(".lista-acompanhando li");
    ok(await p.getAttribute("#painel .form", "aria-busy") === null, "conta/acompanhando: sai do estado \"carregando\" quando a lista chega");
    ok(!/\bnull\b/.test(await p.textContent("#painel")), "conta/acompanhando: nenhum texto \"null\" solto");
    ok(await p.isVisible("text=Outros favoritos") && await p.locator("button:has-text('Adicionar à agenda')").count() === 1,
       "conta/acompanhando: lista com agenda e outros favoritos");
    {
      const [arq] = await Promise.all([p.waitForEvent("download"), p.click("#agenda-favoritos")]).catch(() => [null]);
      const txt = arq ? fs.readFileSync(await arq.path(), "utf8") : "";
      const nPrazos = (txt.match(/BEGIN:VEVENT/g) || []).length;
      ok(arq && arq.suggestedFilename() === "prazos-favoritos.ics" && nPrazos >= 1 && nPrazos <= 2 && txt.includes("TRIGGER:-P3D") &&
         await espera(p, "Arquivo baixado com " + nPrazos), "conta/acompanhando: .ics só com os prazos dos favoritos");
    }
    await p.click("button:has-text('Parar de acompanhar')"); await p.waitForTimeout(600);
    fv = await favorito(uid, outroId);
    ok(valor(fv.acompanhar) === false && (await favoritos(uid)).length === 2, "conta/acompanhando: parar de acompanhar mantém o favorito");
    ok(!/\bnull\b/.test(await p.textContent("#painel")), "conta/acompanhando: sem \"null\" também sem ninguém acompanhado");
    await p.locator(".lista-acompanhando button:has-text('Acompanhar')").first().click(); await p.waitForTimeout(600);
    ok((await favoritos(uid)).length === 2 && await p.locator("button:has-text('Parar de acompanhar')").count() === 1,
       "conta/acompanhando: Acompanhar a partir de outros favoritos");

    // indicar uma fonte: fontes.html leva ao formulário já na categoria "Nova fonte"
    await p.goto(SITE + "fontes.html");
    ok(await p.getAttribute("#indicar-fonte a", "href") === "ideias.html?aba=nova&categoria=fonte", "fontes: link para indicar uma fonte");
    await p.click("#indicar-fonte a"); await p.waitForSelector("#ideia-titulo");
    await p.fill("#ideia-titulo", "Filtro por curso"); await p.waitForTimeout(100);
    ok(await p.inputValue("#ideia-categoria") === "fonte" && await p.isVisible("text=Indique só páginas oficiais") &&
       (await p.getAttribute("#ideia-titulo", "placeholder")).startsWith("Ex.: Incluir"), "ideias: indicar fonte abre em \"Nova fonte\", sem trocar pelo texto");
    await p.click("button:has-text('Cancelar')");
    // mural de ideias
    await p.goto(SITE + "ideias.html"); await p.waitForSelector("#aba-mural");
    ok(await espera(p, "Ainda não há ideias"), "ideias: mural vazio convida a propor");
    await p.click("text=Propor uma ideia"); await p.waitForSelector("#ideia-titulo");
    await p.fill("#ideia-titulo", "Filtro por curso");
    await p.fill("#ideia-problema", "Hoje vejo editais de todos os cursos e perco os do meu.");
    await p.fill("#ideia-como", "Escolher meu curso e ver só os editais dele.");
    await p.waitForTimeout(100);
    ok(await p.inputValue("#ideia-categoria") === "filtro", "ideias: categoria sugerida pelo texto (Busca e filtros)");
    ok((await p.textContent("#previa-resumo")).startsWith("Como pessoa que usa o Radar, quero escolher meu curso"),
       "ideias: resumo padronizado \"Como …, quero …, porque …\"");
    await p.fill("#ideia-como", ""); await p.fill("#ideia-problema", "Quero ver só os editais do meu curso.");
    ok(await p.textContent("#previa-resumo") === "Como pessoa que usa o Radar, quero ver só os editais do meu curso.",
       "ideias: sem \"como deveria\", o pedido do problema vira o \"quero\"");
    await p.fill("#ideia-problema", "Hoje vejo editais de todos os cursos e perco os do meu.");
    await p.fill("#ideia-como", "Escolher meu curso e ver só os editais dele.");
    await p.click("text=Enviar ideia");
    ok(await espera(p, "Ideia enviada!"), "ideias: confirma o envio e mostra Minhas ideias");
    const [id1] = await colecao("ideias");
    ok(id1 && valor(id1.status) === "recebida" && Number(id1.apoios.integerValue) === 0 && valor(id1.categoria) === "filtro" &&
       !Object.keys(id1).some(k => /autor|uid|email/.test(k)), "ideias: gravada sem autor, como recebida e sem apoios");
    ok((await colecao(`perfis/${uid}/minhas_ideias`)).length === 1, "ideias: autoria guardada só no perfil da pessoa");
    // sugestão com nome, para receber resposta
    await p.click("#dar-sugestao");
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "Com o meu nome" }).click();
    ok(await p.isVisible(".dialogo-sugestao a:has-text('Minha conta, Minhas sugestões')"), "sugestão com nome: explica onde chega a resposta");
    await p.locator(".dialogo-sugestao label.chip-check", { hasText: "Problema" }).click();
    await p.fill("#sugestao-texto", "O filtro de prazo some no celular.");
    await p.click(".dialogo-sugestao button[type=submit]");
    ok(await espera(p, "A resposta vai aparecer em Minha conta"), "sugestão com nome: confirma o envio");
    await p.click(".dialogo-sugestao button:has-text('Fechar')");
    const sgNome = (await colecao("sugestoes")).find(x => valor(x.uid) === uid);
    ok(sgNome && valor(sgNome.texto) === "O filtro de prazo some no celular." && !Object.keys(sgNome).some(k => /email/.test(k)),
       "sugestão com nome: gravada com o identificador da conta e sem e-mail");
    {
      const uid2 = await outraPessoa("colega@exemplo.invalid", "colega1234");
      const c2 = await contexto(navegador, { config: configJs(), largura: 1280 });
      const q = await c2.newPage(); q.on("dialog", d => d.accept());
      await q.goto(SITE + "entrar.html?voltar=" + encodeURIComponent("ideias.html?aba=nova"));
      await q.fill("#email", "colega@exemplo.invalid"); await q.fill("#senha", "colega1234"); await q.click("#botao-entrar");
      await q.waitForSelector("#ideia-titulo");
      await q.fill("#ideia-titulo", "Filtrar pelo meu curso");
      await q.fill("#ideia-problema", "Quero ver os editais do meu curso de engenharia.");
      await q.waitForSelector("#parecidas li");
      ok((await q.textContent("#parecidas")).includes("Filtro por curso"), "ideias: mostra ideia parecida antes de enviar");
      await q.click("#parecidas button:has-text('Apoiar esta')");
      ok(await espera(q, "Você apoiou"), "ideias: apoiar a parecida em vez de repetir");
      const [i1] = await colecao("ideias");
      ok(Number(i1.apoios.integerValue) === 1 && (await colecao("ideias")).length === 1, "ideias: contador com 1 apoio e nenhuma ideia repetida");
      const texto = await q.textContent("#painel");
      ok(!texto.includes("Pessoa Teste") && !texto.includes("pessoa@exemplo"), "ideias: o mural não mostra quem escreveu");
      ok(await q.getAttribute(".apoiar", "aria-pressed") === "true", "ideias: o apoio aparece marcado para quem apoiou");
      await q.click(".apoiar"); await q.waitForTimeout(500);
      ok(Number((await colecao("ideias"))[0].apoios.integerValue) === 0, "ideias: retirar o apoio desce o contador");
      await q.click(".apoiar"); await q.waitForTimeout(500);
      // administração
      await api(`${DOCS_FS}/admins/${uid2}`, { method: "PATCH", body: JSON.stringify({ fields: { desde: { stringValue: "teste" } } }) });
      await q.reload(); await q.waitForSelector(".moderacao");
      ok(await q.isVisible("text=Você administra o mural"), "ideias: administrador vê os controles");
      await q.selectOption(".moderacao select[name=status]", "planejada");
      await q.fill(".moderacao textarea", "Vamos fazer no próximo mês.");
      await q.click(".moderacao button[type=submit]");
      ok(await espera(q, "Ideia atualizada."), "ideias: administrador muda a situação e responde");
      await q.click("#acao-conta");
      ok(await q.locator("#menu-conta a.menu-admin").first().getAttribute("href") === "ideias.html", "menu da conta: administrador vê \"Administração do mural\"");
      ok(await q.locator("#menu-conta a.menu-admin").nth(1).getAttribute("href") === "admin.html", "menu da conta: administrador vê \"Painel de administração\"");
      await q.keyboard.press("Escape");
      // painel de administração: só números (contador anônimo, ideias, sugestões)
      const [cont] = await colecao("estatisticas");
      ok(cont && Number(cont.perfis.integerValue) >= 1 && cont.por_vinculo, "contador: criar o perfil pelo site soma 1 " + JSON.stringify(cont));
      await q.goto(SITE + "admin.html"); await q.waitForSelector("#t-contas");
      const textoPainel = await q.textContent("#painel");
      ok(/perfil criado|perfis criados/.test(textoPainel) && textoPainel.includes("Por vínculo principal"), "admin: painel mostra as contas com perfil");
      ok(/ideia no mural|ideias no mural/.test(textoPainel) && textoPainel.includes("Planejada"), "admin: painel mostra as ideias por situação");
      ok(textoPainel.includes("sugestões recebidas"), "admin: painel mostra as sugestões anônimas");
      ok(textoPainel.includes("Com nome") && textoPainel.includes("Anônima") && await q.locator("#painel .resposta-form").count() === 1,
         "admin: diz quais têm nome e só essas podem ser respondidas");
      await q.fill(`#resp-${sgNome.id}`, "Obrigado! Corrigimos o filtro.");
      await q.locator(".resposta-form", { has: q.locator(`#resp-${sgNome.id}`) }).locator("button[type=submit]").click();
      ok(await espera(q, "Resposta enviada."), "admin: responde a sugestão com nome");
      const antesApagar = (await sugestoes()).length;
      await q.locator(".lista-sugestoes li", { hasText: "Queria filtrar por curso de Penedo." }).locator("button:has-text('Apagar')").click();
      await q.click(".dialogo-confirmar button:has-text('Apagar')");
      ok(await espera(q, "Sugestão apagada.") && (await sugestoes()).length === antesApagar - 1, "admin: apaga uma sugestão (ex.: teste)");
      ok(!textoPainel.includes("Pessoa Teste") && !textoPainel.includes("@exemplo"), "admin: painel sem nome nem e-mail de ninguém");
      ok(c2.erros.length === 0, "ideias (colega): sem erros no console " + JSON.stringify(c2.erros));
      await c2.close();
    }
    await p.goto(SITE + "admin.html"); await p.waitForSelector("#painel .aviso");
    ok((await p.textContent("#painel")).includes("só para quem administra") && await p.locator("#t-contas").count() === 0,
       "admin: quem não administra não vê o painel");
    await p.goto(SITE + "conta.html?aba=sugestoes"); await p.waitForSelector(".sugestao-minha");
    ok(await p.locator(".sugestao-minha").count() === 1 && (await p.textContent(".sugestao-minha")).includes("Obrigado! Corrigimos o filtro."),
       "minhas sugestões: a pessoa vê só as com nome, com a resposta");
    await p.click(".sugestao-minha button:has-text('Apagar')"); await p.click(".dialogo-confirmar button:has-text('Apagar')");
    await p.waitForSelector("text=Você ainda não enviou sugestão com o seu nome");
    ok(!(await sugestoes()).some(x => valor(x.uid) === uid), "minhas sugestões: a pessoa apaga a própria");
    await p.goto(SITE + "ideias.html?aba=minhas"); await p.waitForSelector(".ideia");
    ok((await p.textContent(".ideia")).includes("Planejada") && (await p.textContent(".ideia")).includes("Vamos fazer no próximo mês.") &&
       await p.locator(".ideia button:has-text('Editar')").count() === 0 && (await p.textContent(".ideia .apoiar")).includes("1"),
       "ideias: a autora vê situação, resposta e apoios; sem editar depois de analisada");
    await p.click(".ideia button:has-text('Apagar')");
    ok(await p.isVisible(".dialogo-confirmar:has-text('Apagar esta ideia do mural?')") &&
       await p.evaluate(() => document.activeElement.textContent) === "Cancelar",
       "ideias: apagar pede confirmação numa janela do site, com o foco em Cancelar");
    await p.click(".dialogo-confirmar button:has-text('Cancelar')"); await p.waitForTimeout(300);
    ok(await p.locator(".dialogo-confirmar").count() === 0 && (await colecao("ideias")).length === 1,
       "ideias: Cancelar fecha a janela e não apaga");

    // meus grupos (dados.json interceptado: alterado[] já está em uso; aqui só os dados reais)
    await p.goto(SITE + "grupos.html"); await p.waitForSelector("text=Cadastrar um grupo");
    ok(await espera(p, "Você ainda não cadastrou nenhum grupo"), "grupos: estado vazio explica o que cadastrar");
    await p.click("text=Cadastrar um grupo"); await p.waitForSelector("#grupo-nome");
    await p.fill("#grupo-nome", "Grupo de Estudos em Economia Regional");
    await p.selectOption("#grupo-papel", "pesquisador");
    await p.fill("#grupo-link", "http://inseguro.invalid");
    await p.click("#form-grupo button[type=submit]"); await p.waitForTimeout(300);
    ok((await colecao(`perfis/${uid}/grupos`)).length === 0, "grupos: página do grupo só com https");
    await p.fill("#grupo-link", "https://dgp.cnpq.br/dgp/espelhogrupo/1");
    await p.click("#form-grupo summary:has-text('Ciências Sociais Aplicadas')");
    await p.locator("#form-grupo label.chip-check", { hasText: "Economia" }).click();
    await p.fill("#grupo-palavras", "desenvolvimento regional, nordeste");
    ok((await p.$$eval("#form-grupo input[name=alerta]:checked", l => l.map(c => c.value))).join() === "fomento-evento,submissao,chamada-artigos,eventos",
       "grupos: alertas sugeridos (fomento a eventos, recebe trabalhos, chamadas de artigos, eventos)");
    await p.click("#form-grupo button[type=submit]");
    ok(await espera(p, "Grupo cadastrado."), "grupos: cadastro confirmado");
    const [gr] = await colecao(`perfis/${uid}/grupos`);
    ok(gr && valor(gr.nome) === "Grupo de Estudos em Economia Regional" && valor(gr.areas).join() === "economia" &&
       valor(gr.palavras).join() === "desenvolvimento regional,nordeste" && valor(gr.papel) === "pesquisador",
       "grupos: gravado no perfil com áreas, palavras-chave e papel");
    // O esperado sai da mesma regra da página (grupos-regras.js), aplicada aos dados do dia:
    // com os quatro alertas, entram também chamadas de artigos abertas a todas as áreas,
    // eventos que recebem trabalhos e títulos com as palavras-chave.
    const regrasGrupo = (() => {
      const w = {};
      new Function("window", fs.readFileSync(path.join(docs, "js", "grupos-regras.js"), "utf8"))(w);
      return w.RADAR_GRUPOS;
    })();
    const esperadas = regrasGrupo.combinar(dados.itens, { areas: valor(gr.areas), palavras: valor(gr.palavras), alertas: valor(gr.alertas) }).length;
    const deEconomia = dados.itens.filter(i => i.tipo === "evento" && i.areas.includes("economia")).length;
    ok(await p.locator(".grupo .lista-acompanhando li").count() === esperadas && esperadas >= deEconomia && esperadas > 0,
       `grupos: mostra as ${esperadas} oportunidades que combinam (entre elas os ${deEconomia} eventos de economia)`);
    ok((await p.textContent(".grupo")).includes("Fomento para eventos (aberto a todas as áreas)") || !dados.itens.some(i => (i.marcadores || []).includes("fomento-evento")),
       "grupos: explica por que cada oportunidade entrou");
    const [agendaGrupo] = await Promise.all([p.waitForEvent("download"), p.click("text=Agenda do grupo (.ics)")]);
    const ics2 = fs.readFileSync(await agendaGrupo.path(), "utf8");
    ok((ics2.match(/BEGIN:VEVENT/g) || []).length >= 1 && ics2.includes("END:VCALENDAR"), "grupos: agenda do grupo com os prazos");
    await p.goto(SITE); await p.waitForSelector("#para-grupos:not([hidden]) li");
    ok((await p.textContent("#para-grupos")).includes("Para os seus grupos") && (await p.textContent("#para-grupos")).includes("Economia Regional"),
       "index: seção \"Para os seus grupos\" com o grupo e as oportunidades");
    await p.goto(SITE + "conta.html?aba=grupos"); await p.waitForURL(/grupos\.html/);
    ok(true, "conta: a aba Meus grupos leva à página dos grupos");

    // meus estudos: linhas de pesquisa, cadastro à mão, ideias, Lattes (.zip), ORCID e arquivo
    {
      const zlib = require("zlib");
      const amanha = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10), hojeIso = new Date().toISOString().slice(0, 10);
      const extras = [
        { id: "e2eestudo0000001", titulo: "Congresso de Pesca Artesanal 2027: chamada de trabalhos", link: "https://exemplo.invalid/congresso",
          fonte: "Teste", tipo: "evento", areas: ["engenharia-de-pesca"], prazo: amanha, coletado_em: hojeIso, uf: null, alcance: "nacional",
          idioma: "pt", marcadores: ["submissao"], qualis: [], publico: [],
          leitura: { inedito: true, idiomas: ["pt", "es"], modalidades: ["poster", "resumo-expandido"],
                     temas: ["Pesca artesanal e renda", "Aquicultura familiar"], palavras: ["pesca", "artesanal", "renda"] } },
        { id: "e2eestudo0000002", titulo: "International Workshop on Small-Scale Fisheries", link: "https://exemplo.invalid/workshop",
          fonte: "Teste", tipo: "evento", areas: ["engenharia-de-pesca"], prazo: amanha, coletado_em: hojeIso, uf: null, alcance: "internacional",
          idioma: "en", marcadores: ["submissao"], qualis: [], publico: [],
          leitura: { republica: true, idiomas: ["en"], modalidades: ["artigo-completo"], palavras: ["fisheries", "artesanal", "pesca"] } },
      ];
      await p.route("**/dados.json", async r => {
        const d = JSON.parse(fs.readFileSync(path.join(docs, "dados.json"), "utf8"));
        d.itens = [...d.itens, ...extras];
        d.areas_termos = { ...(d.areas_termos || {}), "engenharia-de-pesca": ["pesca", "aquicultura"], economia: ["renda", "economia"] };
        r.fulfill({ contentType: "application/json", body: JSON.stringify(d) });
      });
      await p.goto(SITE + "estudos.html"); await p.waitForSelector("text=Adicionar estudos");
      ok(await espera(p, "Você ainda não cadastrou nenhum estudo"), "estudos: estado vazio explica como começar");
      await p.fill("#linhas", "pesca artesanal, economia solidária"); await p.click("text=Salvar linhas");
      ok(await espera(p, "Linhas de pesquisa salvas.") && valor((await perfil(uid)).linhas).join() === "pesca artesanal,economia solidária",
         "estudos: linhas de pesquisa vão para o perfil");

      await p.click("text=Escrever à mão"); await p.waitForSelector("#estudo-titulo");
      await p.fill("#estudo-titulo", "Pesca artesanal e renda no litoral norte");
      await p.selectOption("#estudo-tipo", "dissertacao");
      await p.fill("#estudo-palavras", "pesca artesanal, renda");
      await p.click("text=Sugerir áreas pelo texto");
      ok(await espera(p, "Áreas sugeridas") && await p.locator("#form-estudo input[name=area][value='engenharia-de-pesca']:checked").count() === 1,
         "estudos: sugere áreas pelo texto e marca no formulário");
      await p.click("#form-estudo button[type=submit]");
      ok(await espera(p, "Estudo adicionado."), "estudos: cadastro à mão confirmado");
      let lista = await colecao(`perfis/${uid}/estudos`);
      ok(lista.length === 1 && valor(lista[0].situacao) === "em-desenvolvimento" && valor(lista[0].tipo) === "dissertacao" &&
         valor(lista[0].areas).includes("engenharia-de-pesca") && valor(lista[0].origem) === "manual" && valor(lista[0].alertas) === true,
         "estudos: gravado com situação, tipo, áreas, origem e alertas");
      let cartao = await p.textContent(".estudo");
      ok(cartao.includes("Congresso de Pesca Artesanal 2027") && cartao.includes("por palavra-chave “pesca artesanal”"),
         "estudos: mostra o evento que combina e o motivo");
      await p.click(".estudo .match-estudo:has-text('Congresso de Pesca') summary:has-text('Ideias para adaptar')");
      let ideias = await p.textContent(".estudo .match-estudo:has-text('Congresso de Pesca') .ideias");
      ok(ideias.includes("Inscreva no eixo “Pesca artesanal e renda”") && ideias.includes("cabe bem em pôster ou resumo"),
         "estudos: ideias com o eixo do edital e a modalidade para pesquisa em andamento");
      const pedido = await p.textContent(".estudo .match-estudo:has-text('Congresso de Pesca') .pedido-ia");
      ok(pedido.includes("Pesca artesanal e renda no litoral norte") && pedido.includes("https://exemplo.invalid/congresso") &&
         pedido.includes("O edital pede trabalho inédito."), "estudos: pedido para IA com o trabalho, o edital e as regras lidas");

      // já apresentado: o inédito pede recorte novo; o workshop aceita versão estendida e é em inglês
      await p.click(".estudo >> text=Editar"); await p.waitForSelector("#estudo-titulo");
      await p.selectOption("#estudo-situacao", "apresentado"); await p.fill("#estudo-ano", "2023");
      await p.click("#form-estudo button[type=submit]"); await espera(p, "Estudo atualizado.");
      await p.$$eval(".estudo details.ideias", l => l.forEach(d => { d.open = true; }));
      ideias = await p.textContent(".estudo");
      ok(ideias.includes("pede trabalho inédito, ou seja, leve um recorte novo") && ideias.includes("aceita versão estendida") &&
         ideias.includes("O evento recebe trabalhos em inglês, ou seja, será preciso traduzir."),
         "estudos: trabalho apresentado recebe as regras de ineditismo, republicação e idioma");

      // Lattes: .zip com o XML em ISO-8859-1, como a Plataforma Lattes gera
      const xml = `<?xml version="1.0" encoding="ISO-8859-1" standalone="no"?>
<CURRICULO-VITAE NUMERO-IDENTIFICADOR="1234567890123456"><DADOS-GERAIS NOME-COMPLETO="Pessoa Teste">
<FORMACAO-ACADEMICA-TITULACAO><MESTRADO STATUS-DO-CURSO="CONCLUIDO" ANO-DE-CONCLUSAO="${new Date().getFullYear() - 2}" NOME-INSTITUICAO="Universidade Teste" TITULO-DA-DISSERTACAO-TESE="Gestão de cooperativas de pescadores"><PALAVRAS-CHAVE PALAVRA-CHAVE-1="cooperativismo" PALAVRA-CHAVE-2="pesca, mar"/></MESTRADO></FORMACAO-ACADEMICA-TITULACAO></DADOS-GERAIS>
<PRODUCAO-BIBLIOGRAFICA><ARTIGOS-PUBLICADOS><ARTIGO-PUBLICADO><DADOS-BASICOS-DO-ARTIGO NATUREZA="COMPLETO" TITULO-DO-ARTIGO="Avaliação da renda na pesca artesanal" ANO-DO-ARTIGO="${new Date().getFullYear() - 1}" IDIOMA="Português"/><DETALHAMENTO-DO-ARTIGO TITULO-DO-PERIODICO-OU-REVISTA="Revista de Economia Teste"/><AUTORES NOME-COMPLETO-DO-AUTOR="Coautora Secreta"/></ARTIGO-PUBLICADO></ARTIGOS-PUBLICADOS>
<TRABALHOS-EM-EVENTOS><TRABALHO-EM-EVENTOS><DADOS-BASICOS-DO-TRABALHO NATUREZA="RESUMO_EXPANDIDO" TITULO-DO-TRABALHO="Small-scale fisheries in Brazil" ANO-DO-TRABALHO="${new Date().getFullYear() - 1}" IDIOMA="Inglês"/><DETALHAMENTO-DO-TRABALHO NOME-DO-EVENTO="World Fisheries Congress"/></TRABALHO-EM-EVENTOS></TRABALHOS-EM-EVENTOS></PRODUCAO-BIBLIOGRAFICA>
<OUTRA-PRODUCAO><ORIENTACOES-EM-ANDAMENTO><ORIENTACAO-EM-ANDAMENTO-DE-MESTRADO><DADOS-BASICOS-DA-ORIENTACAO-EM-ANDAMENTO-DE-MESTRADO TITULO-DO-TRABALHO="Aquicultura familiar no agreste" ANO="${new Date().getFullYear()}" IDIOMA="Português"/><DETALHAMENTO-DA-ORIENTACAO-EM-ANDAMENTO-DE-MESTRADO NOME-DO-ORIENTANDO="Orientando Secreto" TIPO-DE-ORIENTACAO="ORIENTADOR_PRINCIPAL"/></ORIENTACAO-EM-ANDAMENTO-DE-MESTRADO></ORIENTACOES-EM-ANDAMENTO></OUTRA-PRODUCAO>
<DADOS-COMPLEMENTARES><PARTICIPACAO-EM-BANCA-TRABALHOS-CONCLUSAO><PARTICIPACAO-EM-BANCA-DE-MESTRADO><DADOS-BASICOS-DA-PARTICIPACAO-EM-BANCA-DE-MESTRADO TITULO="Políticas de crédito para pescadores" ANO="${new Date().getFullYear() - 1}"/><DETALHAMENTO-DA-PARTICIPACAO-EM-BANCA-DE-MESTRADO NOME-DO-CANDIDATO="Candidata Secreta"/></PARTICIPACAO-EM-BANCA-DE-MESTRADO></PARTICIPACAO-EM-BANCA-TRABALHOS-CONCLUSAO></DADOS-COMPLEMENTARES>
</CURRICULO-VITAE>`;
      const conteudo = Buffer.from(xml, "latin1"), comprimido = zlib.deflateRawSync(conteudo), nome = Buffer.from("curriculo.xml");
      const crc = zlib.crc32(conteudo), local = Buffer.alloc(30), central = Buffer.alloc(46), fim = Buffer.alloc(22);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(comprimido.length, 18); local.writeUInt32LE(conteudo.length, 22); local.writeUInt16LE(nome.length, 26);
      central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
      central.writeUInt32LE(crc, 16); central.writeUInt32LE(comprimido.length, 20); central.writeUInt32LE(conteudo.length, 24);
      central.writeUInt16LE(nome.length, 28); central.writeUInt32LE(0, 42);
      const inicioCentral = local.length + nome.length + comprimido.length;
      fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(1, 8); fim.writeUInt16LE(1, 10);
      fim.writeUInt32LE(central.length + nome.length, 12); fim.writeUInt32LE(inicioCentral, 16);
      const zip = Buffer.concat([local, nome, comprimido, central, nome, fim]);
      await p.setInputFiles("#arquivo-lattes", { name: "1234567890123456.zip", mimeType: "application/zip", buffer: zip });
      await p.waitForSelector("#form-importar");
      const linhasImp = await p.locator(".item-importar").allTextContents();
      ok(linhasImp.length === 5 && linhasImp.some(t => t.includes("Avaliação da renda na pesca artesanal")) &&
         linhasImp.some(t => t.includes("Aquicultura familiar no agreste") && t.includes("Orientador(a)")) &&
         linhasImp.some(t => t.includes("Políticas de crédito para pescadores") && t.includes("Banca")),
         "lattes: lê o .zip em ISO-8859-1 com artigo, evento, formação, orientação e banca " + linhasImp.length);
      await p.click("#form-importar button[type=submit]");
      ok(await espera(p, "5 trabalho(s) importado(s) do Lattes."), "lattes: importa os marcados");
      lista = await colecao(`perfis/${uid}/estudos`);
      const porTitulo = t => lista.find(e => valor(e.titulo) === t);
      const banca = porTitulo("Políticas de crédito para pescadores"), orient = porTitulo("Aquicultura familiar no agreste"),
            evento = porTitulo("Small-scale fisheries in Brazil"), mestrado = porTitulo("Gestão de cooperativas de pescadores");
      ok(lista.length === 6 && valor(banca.papel) === "banca" && valor(banca.alertas) === false && valor(orient.papel) === "orientador" &&
         valor(orient.situacao) === "em-desenvolvimento" && valor(evento.idioma) === "en" && valor(evento.onde) === "World Fisheries Congress" &&
         valor(evento.tipo) === "resumo" && valor(mestrado.palavras).join() === "cooperativismo,pesca mar" && valor(mestrado.origem) === "lattes",
         "lattes: papéis, situação, idioma, evento e palavras-chave gravados (sem vírgula)");
      ok(!JSON.stringify(lista).includes("Secret"), "lattes: nomes de orientandos, coautores e bancas não são gravados");
      await p.$$eval(".estudo details.ideias:first-of-type", l => l.forEach(d => { d.open = true; }));
      await p.screenshot({ path: "/tmp/e2e-estudos.png", fullPage: true }).catch(() => {});
      await p.setInputFiles("#arquivo-lattes", { name: "1234567890123456.zip", mimeType: "application/zip", buffer: zip });
      ok(await espera(p, "Tudo o que veio do Lattes já está na sua lista."), "lattes: não duplica ao importar de novo");
      ok((await p.locator(".secao-estudos h2").allTextContents()).join("|").match(/^Concluídos \(1\)\|Apresentados ou publicados \(3\)\|Orientações \(1\)\|Bancas \(1\)$/),
         "estudos: seções por situação (concluídos, apresentados ou publicados, orientações e bancas)");
      await p.setInputFiles("#arquivo-lattes", { name: "foto.zip", mimeType: "application/zip", buffer: Buffer.from("não é zip") });
      ok(await espera(p, "Este não parece ser o XML do currículo Lattes."), "lattes: recusa arquivo que não é o currículo");

      // ORCID: produções públicas do registro (simulado)
      let pedidoWorks = "";
      await p.route("https://pub.orcid.org/**", r => { pedidoWorks = r.request().url(); r.fulfill({ contentType: "application/json",
        headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ group: [
          { "work-summary": [{ type: "journal-article", title: { title: { value: "Renda e pesca no Nordeste" } }, "publication-date": { year: { value: "2025" } }, "journal-title": { value: "Revista X" } }] },
          { "work-summary": [{ type: "conference-poster", title: { title: { value: "Avaliação da renda na pesca artesanal" } }, "publication-date": { year: { value: "2024" } } }] }] }) }); });
      await p.click("text=Importar do ORCID"); await p.waitForSelector("#form-importar");
      ok(pedidoWorks.endsWith("/works") && (await p.locator(".item-importar").count()) === 1,
         "orcid: lê as produções públicas do número do perfil, sem repetir o que veio do Lattes");
      await p.click("#form-importar button[type=submit]");
      ok(await espera(p, "1 trabalho(s) importado(s) do ORCID."), "orcid: importa o trabalho novo");
      const doOrcid = (await colecao(`perfis/${uid}/estudos`)).find(e => valor(e.titulo) === "Renda e pesca no Nordeste");
      ok(doOrcid && valor(doOrcid.tipo) === "artigo" && valor(doOrcid.situacao) === "publicado" && valor(doOrcid.ano) === 2025 && valor(doOrcid.origem) === "orcid",
         "orcid: artigo publicado com ano e origem");
      await p.unroute("https://pub.orcid.org/**");

      // arquivo do trabalho: PDF com texto (PDF.js no navegador) e TXT
      const linhasPdf = ["Gestao comunitaria da pesca no litoral", "Resumo", "Este trabalho analisa a gestao comunitaria da pesca artesanal.",
                         "Palavras-chave: pesca artesanal; gestao comunitaria; litoral"];
      const corpo = "BT /F1 12 Tf 50 750 Td 16 TL " + linhasPdf.map(l => `(${l}) Tj T*`).join(" ") + " ET";
      const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${corpo.length} >>\nstream\n${corpo}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
      let pdf = "%PDF-1.4\n";
      const offs = objs.map((o, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
      const xref = pdf.length;
      pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")
        + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
      await p.setInputFiles("#arquivo-trabalho", { name: "trabalho.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf, "latin1") });
      await p.waitForSelector("#form-estudo", { timeout: 15000 });
      ok(await p.inputValue("#estudo-titulo") === "Gestao comunitaria da pesca no litoral" &&
         (await p.inputValue("#estudo-resumo")).includes("analisa a gestao comunitaria") &&
         await p.inputValue("#estudo-palavras") === "pesca artesanal, gestao comunitaria, litoral",
         "arquivo: lê título, resumo e palavras-chave de um PDF no navegador");
      await p.click("#form-estudo >> text=Cancelar");
      await p.setInputFiles("#arquivo-trabalho", { name: "imagem.png", mimeType: "image/png", buffer: Buffer.from("x") });
      ok(await espera(p, "Use um arquivo PDF, DOCX ou TXT."), "arquivo: recusa formato que não lê");

      // áreas potenciais pelo histórico, somadas aos interesses
      await p.waitForSelector(".areas-potenciais");
      ok((await p.textContent(".areas-potenciais")).includes("Engenharia de pesca"), "estudos: aponta áreas potenciais pelo histórico");
      const antesAreas = valor((await perfil(uid)).areas);
      if (await p.isVisible(".areas-potenciais button")) {
        await p.click(".areas-potenciais button"); await espera(p, "Áreas adicionadas");
        ok(valor((await perfil(uid)).areas).includes("engenharia-de-pesca"), "estudos: soma as áreas potenciais aos interesses");
        await api(`${DOCS_FS}/perfis/${uid}?updateMask.fieldPaths=areas`, { method: "PATCH",
          body: JSON.stringify({ fields: { areas: { arrayValue: { values: antesAreas.map(v => ({ stringValue: v })) } } } }) });
      }
      await p.goto(SITE); await p.waitForSelector("#para-estudos:not([hidden]) li");
      ok((await p.textContent("#para-estudos")).includes("Para os seus estudos") && (await p.textContent("#para-estudos")).includes("Pesca artesanal e renda no litoral norte"),
         "index: seção \"Para os seus estudos\" com o trabalho e os eventos");
      await p.unroute("**/dados.json");
    }

    // conta
    await p.goto(SITE + "conta.html"); await p.waitForSelector("input[name=nome_exibicao]");
    ok(await p.isVisible("#primeiros-passos") && await p.locator("#primeiros-passos li").count() === 6,
       "conta: roteiro de primeiros passos na aba Perfil");
    await p.click("#primeiros-passos button:has-text('Ocultar roteiro')");
    ok(await p.locator("#primeiros-passos").count() === 0 && await p.evaluate(() => document.activeElement.id === "titulo"),
       "conta: ocultar o roteiro tira a caixa e devolve o foco ao título");
    await p.reload(); await p.waitForSelector("input[name=nome_exibicao]");
    ok(await p.locator("#primeiros-passos").count() === 0, "conta: roteiro oculto não volta");
    ok(await p.inputValue("select[name=uf]") === "AL" && await p.inputValue("#campo-lattes") === "http://lattes.cnpq.br/1234567890123456" &&
       await p.getAttribute("#dica-orcid a", "href") === "https://orcid.org/0000-0002-1825-0097",
       "conta/perfil: mostra estado e perfis acadêmicos, com link para abrir");
    ok(await p.evaluate(() => {
      const h = [...document.querySelectorAll("#painel select, #painel input[name=nome_exibicao], #painel input[name=instituicao]")]
        .map(e => Math.round(e.getBoundingClientRect().height));
      const t = document.querySelector("#titulacao").getBoundingClientRect(), i = document.querySelector("input[name=instituicao]").getBoundingClientRect();
      return new Set(h).size === 1 && (innerWidth < 900 || Math.abs(t.top - i.top) < 2);
    }), "conta/perfil: seletores e caixas com a mesma altura, colunas alinhadas");
    await p.fill("#campo-linkedin", ""); await p.selectOption("#titulacao", "doutorado");
    await p.locator("#grupo-vinculos label.chip-check", { hasText: "Pesquisador(a)" }).click();
    await p.click("text=Salvar alterações"); await espera(p, "Dados salvos.");
    pf = await perfil(uid);
    ok(valor(pf.linkedin) === null && valor(pf.titulacao) === "doutorado" && valor(pf.vinculos).join() === "estudante-pos,docente,pesquisador",
       "conta/perfil: altera titulação e vínculos e apaga o LinkedIn");
    ok(await p.isVisible("text=ainda não foi confirmado"), "conta: avisa que o e-mail não foi confirmado");
    await p.fill("input[name=nome_exibicao]", "Pessoa Teste"); await p.click("text=Salvar alterações");
    ok(await espera(p, "Dados salvos."), "conta/perfil: salvo");

    // foto opcional: o navegador recorta e reduz; vai para o perfil como data URL
    ok(await p.locator(".bloco-foto .avatar img").count() === 0 && await p.isHidden(".bloco-foto button:has-text('Remover foto')"),
       "foto: sem foto, mostra as iniciais e esconde Remover");
    const png = Buffer.from(await p.evaluate(() => {
      const c = document.createElement("canvas"); c.width = 900; c.height = 600;
      const x = c.getContext("2d");
      for (let i = 0; i < 900; i += 3) { x.fillStyle = `hsl(${i % 360},70%,50%)`; x.fillRect(i, 0, 3, 600); }  // listras: imagem "pesada"
      return c.toDataURL("image/png").split(",")[1];
    }), "base64");
    await p.setInputFiles("#arquivo-foto", { name: "eu.png", mimeType: "image/png", buffer: png });
    ok(await espera(p, "Foto salva."), "foto: salva ao escolher o arquivo");
    pf = await perfil(uid);
    ok(/^data:image\/jpeg;base64,/.test(valor(pf.foto)) && valor(pf.foto).length <= 60000,
       "foto: gravada como JPEG pequeno " + (valor(pf.foto) || "").length);
    ok(await p.evaluate(() => { const i = document.querySelector(".bloco-foto .avatar img"); return i && i.naturalWidth === 160 && i.naturalHeight === 160; }),
       "foto: reduzida para 160x160");
    ok(await p.locator("#acao-conta .avatar img").count() === 1 && await p.locator("#menu-conta .menu-conta-cab .avatar img").count() === 1,
       "foto: aparece na bolinha do botão e do menu sem recarregar");
    await p.setInputFiles("#arquivo-foto", { name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("oi") });
    ok(await espera(p, "Use uma imagem JPEG, PNG ou WebP."), "foto: recusa arquivo que não é imagem");

    // ORCID: registro público (simulado aqui); nada é salvo sem confirmar
    let pedidosOrcid = 0;
    await p.route("https://pub.orcid.org/**", r => { pedidosOrcid++; r.fulfill({ contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({
        person: { name: { "given-names": { value: "Josiah" }, "family-name": { value: "Carberry" } },
                  keywords: { keyword: [{ content: "LGPD" }, { content: "Sistemas de informação" }] } },
        "activities-summary": {
          employments: { "affiliation-group": [{ summaries: [{ "employment-summary": { "role-title": "Professor",
            organization: { name: "Universidade Federal de Alagoas" }, "end-date": null } }] }] },
          works: { group: [{ "work-summary": [{ title: { title: { value: "Proteção de dados no setor público" } } }] }] } } }) }); });
    await p.route("**/dados.json", async r => {
      const d = JSON.parse(fs.readFileSync(path.join(docs, "dados.json"), "utf8"));
      d.areas_termos = { direito: ["direito", "lgpd"], "sistemas-de-informacao": ["sistemas de informacao"] };
      r.fulfill({ contentType: "application/json", body: JSON.stringify(d) });
    });
    await p.reload(); await p.waitForSelector("input[name=nome_exibicao]");
    const areasAntes = valor((await perfil(uid)).areas);
    await p.click("text=Buscar dados públicos do ORCID");
    await p.waitForSelector(".orcid-resumo");
    const resumo = await p.textContent(".orcid-resumo");
    await p.screenshot({ path: "/tmp/e2e-fb-orcid.png", fullPage: true }).catch(() => {});
    ok(pedidosOrcid === 1 && resumo.includes("Josiah Carberry") && resumo.includes("Professor, Universidade Federal de Alagoas") &&
       resumo.includes("LGPD, Sistemas de informação") && resumo.includes("Produções públicas1"),
       "orcid: mostra nome, vínculo, palavras-chave e produções");
    await p.click("text=Usar nome e instituição no formulário");
    ok(await p.inputValue("input[name=nome_exibicao]") === "Josiah Carberry" && await p.inputValue("input[name=instituicao]") === "Universidade Federal de Alagoas" &&
       valor((await perfil(uid)).nome_exibicao) === "Pessoa Teste", "orcid: preenche o formulário sem salvar");
    const sugerir = p.locator(".orcid-areas button");
    await sugerir.waitFor();
    ok((await sugerir.textContent()) === "Incluir Sistemas de informação nos interesses", "orcid: sugere só as áreas que faltam " + await sugerir.textContent());
    await sugerir.click(); await espera(p, "Áreas incluídas nos seus interesses.");
    ok(valor((await perfil(uid)).areas).join() === [...areasAntes, "sistemas-de-informacao"].join(), "orcid: inclui a área sugerida ao confirmar");
    await api(`${DOCS_FS}/perfis/${uid}?updateMask.fieldPaths=areas`, { method: "PATCH",
      body: JSON.stringify({ fields: { areas: { arrayValue: { values: areasAntes.map(v => ({ stringValue: v })) } } } }) });
    await p.unroute("https://pub.orcid.org/**"); await p.unroute("**/dados.json");
    await p.goto(SITE + "conta.html?aba=notificacoes"); await p.waitForSelector("text=O Radar não envia e-mails");
    ok(await p.locator("input[name=quer_newsletter], input[name=canal]").count() === 0 && !(await p.isVisible("text=Retirar autorização")),
       "conta/alertas: sem newsletter; explica onde os avisos aparecem");
    // Quem autorizou a newsletter antes pode retirar a autorização.
    await api(`${DOCS_FS}/perfis/${uid}?updateMask.fieldPaths=quer_newsletter&updateMask.fieldPaths=newsletter_em`, { method: "PATCH",
      body: JSON.stringify({ fields: { quer_newsletter: { booleanValue: true }, newsletter_em: { timestampValue: new Date().toISOString() } } }) });
    await p.goto(SITE + "conta.html?aba=privacidade"); await p.waitForSelector("text=Retirar autorização");
    await p.click("text=Retirar autorização"); await espera(p, "Autorização retirada.");
    pf = await perfil(uid);
    ok(valor(pf.quer_newsletter) === false && valor(pf.newsletter_em) === null && !(await p.isVisible("text=Retirar autorização")),
       "conta/privacidade: retirada da newsletter antiga zera a data");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("text=Baixar meus dados")]);
    const exp = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
    ok(exp.conta.email === "pessoa@exemplo.invalid" && exp.perfil.nome_exibicao === "Pessoa Teste" && exp.favoritos.length === 2 && exp.favoritos.some(f => f.acompanhar) && exp.favoritos.some(f => f.visto_em) &&
       exp.perfil.uf === "AL" && exp.perfil.idiomas.join() === "pt,en,es" &&
       exp.perfil.consentimento_em, "conta/privacidade: exportação JSON completa");
    ok(/^data:image\/jpeg;base64,/.test(exp.perfil.foto || ""), "conta/privacidade: exportação traz a foto");
    ok(Array.isArray(exp.grupos) && exp.grupos.length === 1 && exp.grupos[0].nome === "Grupo de Estudos em Economia Regional",
       "conta/privacidade: exportação traz os grupos");
    ok(exp.ideias_escritas.length === 1 && exp.ideias_escritas[0].titulo === "Filtro por curso" && Array.isArray(exp.ideias_apoiadas),
       "conta/privacidade: exportação traz as ideias escritas e as apoiadas");
    await p.screenshot({ path: "/tmp/e2e-fb-privacidade.png", fullPage: true }).catch(() => {});
    await p.goto(SITE + "conta.html?aba=seguranca"); await p.waitForSelector("input[name=nova]");
    await p.fill("input[name=nova]", "novaSenha456"); await p.fill("input[name=confirmar]", "novaSenha456");
    await p.click("text=Salvar nova senha");
    ok(await espera(p, "Senha alterada."), "conta/segurança: senha trocada");
    await p.click("text=Sair da conta"); await p.waitForURL(/motivo=saiu/);
    ok(await espera(p, "Você saiu da sua conta."), "sair: volta para entrar");

    // login com senha
    await p.fill("#email", "pessoa@exemplo.invalid"); await p.fill("#senha", "segredo123"); await p.click("#botao-entrar");
    ok(await espera(p, "E-mail ou senha incorretos"), "entrar: senha antiga é recusada");
    await p.goto(SITE + "entrar.html?voltar=" + encodeURIComponent("oportunidade.html?id=" + umId));
    await p.fill("#email", "pessoa@exemplo.invalid"); await p.fill("#senha", "novaSenha456"); await p.click("#botao-entrar");
    await p.waitForURL(/oportunidade\.html\?id=/);
    ok(true, "entrar: com a senha nova, volta para a página de origem");
    await p.goto(SITE + "entrar.html?voltar=" + encodeURIComponent("https://golpe.invalid/"));
    await p.waitForURL(u => !u.toString().includes("entrar.html"));
    ok(p.url().startsWith(SITE), "entrar: não redireciona para fora do site");

    // esqueci a senha
    await p.goto(SITE + "conta.html?aba=seguranca"); await p.waitForSelector("text=Sair da conta");
    await p.click("text=Sair da conta"); await p.waitForURL(/motivo=saiu/);
    await p.fill("#email", "pessoa@exemplo.invalid"); await p.click("#esqueci");
    ok(await espera(p, "O link leva para a troca de senha"), "entrar: esqueci a senha dá resposta genérica");
    ok((await codigos("PASSWORD_RESET", "pessoa@exemplo.invalid")).length === 1, "entrar: e-mail de troca de senha enviado");

    // link por e-mail, mesmo aparelho (e-mail guardado)
    await p.click("#botao-link");
    ok(await espera(p, "Abra o link de preferência neste aparelho"), "entrar: link por e-mail enviado");
    const [linkMesmo] = await codigos("EMAIL_SIGNIN", "pessoa@exemplo.invalid");
    ok(linkMesmo && new URL(new URL(linkMesmo.oobLink).searchParams.get("continueUrl")).pathname.endsWith("/entrar.html"),
       "entrar: o link volta para entrar.html");
    await p.goto(linkDeEntrada(linkMesmo)); await p.waitForURL(u => !u.toString().includes("entrar.html"));
    ok(true, "link por e-mail: login concluído em entrar.html");
    await p.waitForSelector("#acao-conta:not([hidden])");
    ok(await p.textContent("#acao-conta-rotulo") === "Pessoa", "link por e-mail: sessão ativa, com o nome no cabeçalho");

    // menu da conta no cabeçalho: avatar, nome, abas da conta e Sair
    ok(await p.locator("#acao-conta .avatar img").count() === 1, "menu da conta: avatar com a foto do perfil");
    ok(await p.isHidden("#menu-conta"), "menu da conta: fechado ao carregar");
    await p.click("#acao-conta");
    ok(await p.isVisible("#menu-conta") && await p.getAttribute("#acao-conta", "aria-expanded") === "true",
       "menu da conta: abre ao clicar");
    const caixaMenu = await p.locator("#menu-conta").boundingBox();
    ok(caixaMenu.x >= 0 && caixaMenu.x + caixaMenu.width <= p.viewportSize().width, "menu da conta: cabe na tela");
    const itensMenu = await p.locator("#menu-conta [role=menuitem]").allTextContents();
    ok(["Perfil", "Interesses", "Acompanhando", "Meus favoritos", "Meus estudos", "Meus grupos", "Alertas", "Privacidade e dados",
        "Segurança", "Sair"].every(t => itensMenu.includes(t)), "menu da conta: lista as abas da conta " + itensMenu.join("|"));
    await p.screenshot({ path: "/tmp/e2e-fb-menu-foto.png" }).catch(() => {});
    ok(!itensMenu.includes("Administração do mural"), "menu da conta: sem o item de administração para quem não administra");
    ok(await p.evaluate(() => { const [a, n] = [".menu-conta-cab .avatar", ".menu-conta-cab strong"].map(s => document.querySelector(s).getBoundingClientRect());
                                return a.bottom <= n.top; }), "menu da conta: foto em cima do nome");
    ok((await p.textContent("#menu-conta")).includes("pessoa@exemplo.invalid"), "menu da conta: mostra o e-mail de quem entrou");
    await p.keyboard.press("Escape");
    ok(await p.isHidden("#menu-conta"), "menu da conta: Esc fecha");
    await p.focus("#acao-conta"); await p.keyboard.press("ArrowDown");
    ok(await p.evaluate(() => document.activeElement.textContent) === "Perfil", "menu da conta: seta para baixo abre no primeiro item");
    await p.keyboard.press("Escape");
    await p.click("#acao-conta"); await p.click("#menu-conta >> text=Interesses");
    await p.waitForURL(/aba=interesses/);
    ok(true, "menu da conta: o item leva à aba da conta");
    await p.waitForSelector(".areas-agrupadas");
    await p.$$eval(".areas-agrupadas details", l => l.forEach(d => { d.open = true; }));
    const livres = await p.$$eval(".areas-agrupadas input[name=area]:not(:checked)", l => l.map(c => c.value));
    for (const v of livres) await p.click(`.areas-agrupadas input[value="${v}"]`);
    ok(await p.locator(".areas-agrupadas input[name=area]:checked").count() === 20 &&
       await p.isVisible("text=Escolha no máximo 20 áreas."), "conta/interesses: no máximo 20 áreas (limite das regras), com aviso");
    await p.goto(SITE + "conta.html"); await p.waitForSelector(".bloco-foto");
    await p.click("text=Remover foto"); await espera(p, "Foto removida.");
    ok(valor((await perfil(uid)).foto) === null && await p.textContent("#acao-conta .avatar") === "PT",
       "foto: remover volta às iniciais");

    // link por e-mail, outro aparelho (pede o e-mail) e pessoa nova (aceite cria o perfil)
    {
      const c = await contexto(navegador, { config: configJs(), largura: 1280 });
      const q = await c.newPage();
      await q.goto(SITE + "entrar.html"); await q.fill("#email", "nova@exemplo.invalid"); await q.click("#botao-link");
      await espera(q, "Abra o link");
      const [l] = await codigos("EMAIL_SIGNIN", "nova@exemplo.invalid");
      const q2 = await (await contexto(navegador, { config: configJs(), largura: 1280 })).newPage();
      await q2.goto(linkDeEntrada(l)); await q2.waitForSelector("#email-link");
      ok(true, "link em outro aparelho: pede o e-mail para concluir");
      await q2.fill("#email-link", "nova@exemplo.invalid"); await q2.click("text=Concluir entrada");
      await q2.waitForURL(/aceitar=1/);
      ok(await espera(q2, "aceite os Termos de Uso"), "pessoa nova por link: pede o aceite antes de usar a conta");
      const novo = (await usuarios()).find(x => x.email === "nova@exemplo.invalid");
      ok(novo && !(await perfil(novo.localId)), "pessoa nova por link: sem perfil antes do aceite");
      await q2.locator("form.alerta-laranja input[type=checkbox]").first().check();
      await q2.click("text=Aceitar e continuar"); await q2.waitForURL(/personalizar\.html/);
      const pn = await perfil(novo.localId);
      ok(pn && valor(pn.quer_newsletter) === false && !!valor(pn.consentimento_em), "pessoa nova por link: perfil criado com o aceite");
      await q2.screenshot({ path: "/tmp/e2e-fb-desktop.png" }).catch(() => {});
      await c.close(); await q2.context().close();
    }

    // nova versão dos termos
    {
      const c = await contexto(navegador, { config: configJs("2027-01-01"), largura: 1280 });
      const q = await c.newPage();
      await q.goto(SITE + "entrar.html"); await q.fill("#email", "pessoa@exemplo.invalid"); await q.fill("#senha", "novaSenha456");
      await q.click("#botao-entrar"); await q.waitForURL(/aceitar=1/);
      await q.locator("form.alerta-laranja input[type=checkbox]").first().check();
      await q.click("text=Aceitar e continuar"); await q.waitForURL(u => !u.toString().includes("aceitar"));
      ok(valor((await perfil(uid)).termos_versao) === "2027-01-01", "termos: nova versão aceita e datada");
      ok(c.erros.length === 0, "termos: sem erros " + JSON.stringify(c.erros));
      await c.close();
    }

    // atalhos da lista: prazo crítico (até 3 dias) e novidades (últimos 2 dias), com etiqueta "Nova"
    {
      const c = await contexto(navegador, { config: configJs("2026-11-30"), largura: 1280 });
      const q = await c.newPage();
      await q.goto(SITE); await q.waitForSelector(".cartao");
      const n = async id => Number((await q.textContent(id)).replace(/\D/g, ""));
      await q.click("#atalho-critico");
      const crit = await q.$$eval(".cartao .selo-prazo, .cartao [class*=prazo-]", l => l.length);
      const dias = await q.$$eval(".cartao", cs => cs.map(c => c.textContent));
      ok(await q.getAttribute("#atalho-critico", "aria-pressed") === "true" &&
         (await q.locator(".cartao").count()) === await n("#n-critico") &&
         dias.every(t => /Termina hoje|Termina amanhã|Faltam [23] dias/.test(t)), "atalho: terminam em até 3 dias " + (await n("#n-critico")));
      await q.click("#atalho-novas");
      ok(await q.getAttribute("#atalho-critico", "aria-pressed") === "false" && await q.getAttribute("#atalho-novas", "aria-pressed") === "true" &&
         (await q.locator(".cartao").count()) === await n("#n-novas") &&
         (await q.locator(".cartao").count()) === (await q.locator(".cartao .etq-nova").count()), "atalho: chegaram nos últimos 2 dias, todas com \"Nova\" " + (await n("#n-novas")));
      await q.click("#atalho-novas");
      ok(await q.getAttribute("#atalho-novas", "aria-pressed") === "false" && (await q.locator(".cartao").count()) === await n("#n-prazo"),
         "atalho: clicar de novo volta à lista com prazo");
      // filtros no computador: fixos ao rolar a lista, com rolagem própria até "Limpar filtros"
      await q.setViewportSize({ width: 1280, height: 720 });
      await q.mouse.wheel(0, 2500); await q.mouse.move(150, 400); await q.mouse.wheel(0, 4000); await q.waitForTimeout(300);
      ok(await q.$eval("#filtros", e => e.scrollHeight > e.clientHeight && e.scrollTop + e.clientHeight >= e.scrollHeight - 1 &&
         e.getBoundingClientRect().bottom <= innerHeight), "filtros: rolagem própria no computador");
      await c.close();
    }

    // divulgação: link com seleção pronta, página "Divulgar" (cartaz com QR), "Números" e cartão do edital
    {
      const c = await contexto(navegador, { config: configJs("2026-11-30"), largura: 1280 });
      const q = await c.newPage();
      await q.goto(SITE + "?grande=ciencias-humanas&publico=graduacao");
      await q.waitForSelector(".cartao");
      const n = async id => Number((await q.textContent(id)).replace(/\D/g, ""));
      const noLink = await n("#n-prazo") + await n("#n-sem-prazo");
      ok(await q.isVisible("#selecao") && (await q.textContent("#selecao-texto")) === "Ciências Humanas · Graduação" &&
         await q.evaluate(() => localStorage.getItem("radar-filtros")) === null, "link: aplica a seleção sem gravar os filtros da pessoa");
      await q.evaluate(() => { window.__copiado = ""; navigator.clipboard.writeText = async t => { window.__copiado = t; }; });
      await q.click("#copiar-selecao");
      const copiado = await q.evaluate(() => window.__copiado);
      ok(/\?grande=ciencias-humanas&publico=graduacao$/.test(copiado), "link: \"Copiar link destes filtros\" refaz o mesmo endereço " + copiado);
      await q.click("#sair-selecao"); await q.waitForSelector(".cartao");
      ok(!(await q.isVisible("#selecao")) && await n("#n-prazo") + await n("#n-sem-prazo") > noLink, "link: \"Ver com os meus filtros\" volta à lista completa");

      await q.goto(SITE + "divulgar.html?grande=ciencias-humanas&publico=graduacao");
      await q.waitForSelector("#cartaz-qr svg");
      const conta = Number((await q.textContent("#div-conta")).replace(/\D/g, ""));
      ok(conta === noLink && (await q.inputValue("#div-link")).endsWith("?grande=ciencias-humanas&publico=graduacao") &&
         (await q.textContent("#cartaz-titulo")) === "em Ciências Humanas · Graduação",
         `divulgar: mesma contagem da lista (${conta}), link e título do cartaz`);
      ok((await q.inputValue("#txt-estudantes")).includes(await q.inputValue("#div-link")) &&
         (await q.inputValue("#txt-coordenacao")).includes("Unidade Educacional Penedo"), "divulgar: textos prontos com o link e o vínculo");
      await q.click("#div-mostrar-numero");
      ok((await q.textContent("#cartaz-numero")) === "", "divulgar: cartaz sem o número do dia, se pedido");

      await q.goto(SITE + "numeros.html");
      await q.waitForSelector("#por-grande li");
      const abertas = Number((await q.textContent("#destaques li strong")).replace(/\D/g, ""));
      ok(abertas > 0 && await q.locator("#por-grande a[href*='grande=']").count() > 0 && await q.locator("#por-mes li").count() > 0,
         "números: destaques, barras com link para a lista filtrada e registro por mês");
      if (JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "docs", "numeros.json"), "utf8")).cobertura) {
        await q.waitForSelector("#cobertura:not([hidden]) #linhas-cobertura tr");
        ok(await q.locator("#linhas-cobertura th[scope=row]").count() === 49 &&
           await q.locator("#linhas-cobertura th[scope=colgroup]").count() === 9 &&
           /\d+ áreas\./.test(await q.textContent("#resumo-cobertura")) &&
           (await q.getAttribute("#linhas-cobertura th[scope=row] a >> nth=0", "href")).startsWith("./?area="),
           "números: cobertura com as 49 áreas por grande área, resumo e link para a lista da área");
      }

      await q.goto(SITE + "oportunidade.html?id=" + encodeURIComponent(dados.itens[0].id));
      await q.waitForSelector("#baixar-cartao");
      const [baixado] = await Promise.all([q.waitForEvent("download"), q.click("#baixar-cartao")]);
      const arq = await baixado.path(), png = fs.readFileSync(arq);
      ok(baixado.suggestedFilename() === "radar-" + dados.itens[0].id + ".png" && png.slice(1, 4).toString() === "PNG" && png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350,
         "cartão: PNG 1080x1350 baixado no aparelho");
      ok(c.erros.length === 0, "divulgação: sem erros no console " + c.erros.join(" | "));
      await c.close();
    }

    // vínculo institucional (Ascom/Ufal): linha no topo e brasão no rodapé de todas as páginas
    {
      const c = await contexto(navegador, { config: configJs("2026-11-30"), largura: 1280 });
      const q = await c.newPage(); const faltam = [];
      for (const pg of ["", "oportunidade.html", "calendario.html", "boletim.html", "publicar.html", "fontes.html", "privacidade.html",
                        "termos.html", "numeros.html", "divulgar.html", "guia.html", "entrar.html", "cadastro.html", "personalizar.html", "conta.html", "ideias.html", "grupos.html", "estudos.html"]) {
        await q.goto(SITE + pg); await q.waitForLoadState("load");
        const r = await q.evaluate(() => {
          const img = document.querySelector(".rodape .assinatura-ufal img");
          const v = document.querySelector(".topo .vinculo");
          const x = document.querySelector(".rodape .rodape-extensao");
          return { img: !!img && img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().height >= 70,
                   vinculo: !!v && /Universidade Federal de Alagoas/.test(v.textContent),
                   extensao: !!x && /extensão da Ufal, em atualização constante/.test(x.textContent) };
        });
        if (!r.img || !r.vinculo || !r.extensao) faltam.push(pg || "index");
      }
      ok(faltam.length === 0, "marca: brasão (>= 70 px), vínculo e lembrete de extensão em todas as páginas " + JSON.stringify(faltam));
      await c.close();
    }

    // aviso de boas-vindas (projeto de extensão em desenvolvimento) e Guia do Radar
    {
      const c = await navegador.newContext({ viewport: { width: 380, height: 860 }, serviceWorkers: "block", comAviso: true });
      await c.route("**/conta-config.js", r => r.fulfill({ contentType: "text/javascript", body: configJs("2026-11-30") }));
      const q = await c.newPage();
      await q.goto(SITE + "privacidade.html"); await q.waitForTimeout(400);
      ok(await q.locator("#aviso-extensao").count() === 0, "aviso: não abre por cima da política de privacidade");
      await q.goto(SITE); await q.waitForSelector("#aviso-extensao[open]");
      ok(await q.evaluate(() => document.activeElement.id === "aviso-entendi") &&
         /projeto de extensão da Universidade Federal de Alagoas/.test(await q.textContent("#aviso-extensao")),
         "aviso: abre na primeira visita, com foco no botão Entendi");
      await q.keyboard.press("Escape"); await q.waitForTimeout(200);
      ok(await q.evaluate(() => document.getElementById("aviso-extensao")?.open === true), "aviso: Esc não fecha, é preciso dar o ok");
      await q.click("#aviso-entendi");
      ok(await q.locator("#aviso-extensao").count() === 0 &&
         await q.evaluate(() => sessionStorage.getItem("radar-aviso-extensao") === "1" && localStorage.getItem("radar-ok-privacidade") === "2026-12-28"),
         "aviso: Entendi e concordo fecha e guarda o OK de privacidade");
      await q.reload(); await q.waitForSelector(".cartao"); await q.waitForTimeout(300);
      ok(await q.locator("#aviso-extensao").count() === 0, "aviso: não volta na mesma visita");
      {  // nova visita (outra aba) sem conta: o aviso volta; com conta: só o OK de privacidade, uma vez
        const q2 = await c.newPage(); await q2.goto(SITE); await q2.waitForSelector("#aviso-extensao[open]");
        ok(/projeto de extensão/.test(await q2.textContent("#aviso-extensao")) && /não usa cookies/.test(await q2.textContent("#aviso-extensao")),
           "aviso: sem conta, volta a cada visita com o OK de cookies");
        await q2.click("#aviso-entendi");
        await q2.evaluate(() => localStorage.removeItem("radar-ok-privacidade"));
        const q3 = await c.newPage(); await q3.addInitScript(() => localStorage.setItem("radar-com-conta", "1")); await q3.goto(SITE); await q3.waitForSelector("#aviso-extensao[open]");
        const t = await q3.textContent("#aviso-extensao");
        ok(!/projeto de extensão/.test(t) && /sessão de acesso/.test(t), "aviso: com conta, só o OK de privacidade");
        await q3.click("#aviso-entendi");
        // o Firebase da aba anterior apaga a marca (no teste não há login de verdade): repõe antes de abrir
        const q4 = await c.newPage(); await q4.addInitScript(() => localStorage.setItem("radar-com-conta", "1")); await q4.goto(SITE); await q4.waitForSelector(".cartao"); await q4.waitForTimeout(300);
        ok(await q4.locator("#aviso-extensao").count() === 0, "aviso: com conta e OK dado, nada aparece");
        await q4.evaluate(() => localStorage.removeItem("radar-com-conta"));
        await Promise.all([q2.close(), q3.close(), q4.close()]);
      }
      await q.click('a:has-text("Guia e trilhas")'); await q.waitForSelector("#trilhas");
      ok(q.url().endsWith("guia.html") && await q.locator(".trilha").count() >= 8 && await q.locator("#perguntas details").count() >= 5,
         "guia: abre pela página inicial, com trilhas, guias curtos e perguntas");
      ok(await q.getAttribute('#trilhas a:has-text("iniciação científica")', "href") === "./?publico=iniciacao-cientifica",
         "guia: trilha leva à lista já filtrada");
      await q.click('#trilhas a:has-text("iniciação científica")'); await q.waitForSelector(".cartao");
      ok(await q.isChecked('#publicos input[value="iniciacao-cientifica"]') && !(await q.isChecked('#publicos input[value="doutorado"]')),
         "guia: o link da trilha marca só o público escolhido");
      await q.goto(SITE + "guia.html#melhorias"); await q.click("#perguntas summary >> nth=0");
      ok(await q.isVisible("#perguntas details[open] p"), "guia: pergunta abre ao clicar");
      await c.close();
    }

    // novidades da semana: só a semana mais recente no início (aberta até fechar) e todas no Guia
    {
      const nov = JSON.parse(fs.readFileSync(path.join(__dirname, "../../docs/novidades.json"), "utf8"));
      const c = await contexto(navegador, { config: configJs("2026-11-30") });
      const q = await c.newPage();
      await q.goto(SITE); await q.waitForSelector("details#novidades");
      ok(await q.evaluate(() => document.getElementById("novidades").open) &&
         await q.locator("#novidades li").count() === nov.semanas[0].itens.length,
         "novidades: abertas no início com os itens da semana mais recente");
      await q.click("#novidades summary");
      await q.waitForFunction(() => localStorage.getItem("radar-novidades-vista"), null, { timeout: 3000 }).catch(() => {});
      ok(await q.evaluate(() => localStorage.getItem("radar-novidades-vista")) === nov.semanas[0].inicio,
         "novidades: fechar guarda a semana vista no aparelho");
      await q.reload(); await q.waitForSelector("details#novidades");
      ok(await q.evaluate(() => !document.getElementById("novidades").open), "novidades: continuam fechadas depois de vistas");
      await q.click("#novidades summary"); await q.click('#novidades a:has-text("semanas anteriores")'); await q.waitForSelector("#novidades-lista h3");
      ok(await q.locator("#novidades-lista h3").count() === nov.semanas.length &&
         /^Semana de \d+( de \S+( de \d{4})?)? a \d+ de \S+ de \d{4}$/.test(await q.textContent("#novidades-lista h3 >> nth=0")),
         "novidades: o Guia lista todas as semanas");
      await c.close();
    }

    // excluir: login antigo exige a senha (auth/requires-recent-login)
    await p.clock.install();
    await p.goto(SITE + "conta.html?aba=privacidade"); await p.waitForSelector("text=Excluir minha conta");
    await p.clock.fastForward("10:00");
    await p.click("text=Excluir minha conta");
    await p.check("#titulo-exclusao ~ label input[type=checkbox]");
    await p.click("text=Excluir definitivamente");
    ok(await espera(p, "Por segurança, confirme sua senha"), "excluir: login antigo pede a senha de novo");
    ok((await favoritos(uid)).length === 2 && !!(await perfil(uid)), "excluir: nada é apagado antes de confirmar a senha");
    await p.fill("form.alerta-laranja input[type=password]", "novaSenha456");
    await p.click("text=Confirmar e excluir"); await p.waitForURL(/motivo=excluida/);
    ok(!(await usuarios()).some(x => x.localId === uid) && !(await perfil(uid)) && (await favoritos(uid)).length === 0,
       "excluir: favoritos, perfil e usuário apagados");
    ok((await colecao("ideias")).length === 0, "excluir: as ideias da pessoa saem do mural");
    ok((await colecao(`perfis/${uid}/grupos`)).length === 0, "excluir: os grupos da pessoa são apagados");
    ok((await colecao(`perfis/${uid}/estudos`)).length === 0, "excluir: os estudos da pessoa são apagados");
    ok(await espera(p, "Sua conta e seus dados foram excluídos."), "excluir: confirmação na tela");
    ok(ctx.erros.length === 0, "fluxo completo: sem erros no console " + JSON.stringify(ctx.erros));
    await ctx.close();

    // ------------------------------------------------ 3. service worker
    {
      const c = await navegador.newContext();
      await c.route("**/conta-config.js", r => r.fulfill({ contentType: "text/javascript", body: configJs() }));
      const q = await c.newPage();
      await q.goto(SITE); await q.evaluate(() => navigator.serviceWorker.ready);
      await q.reload(); await q.goto(SITE + "conta.html"); await q.goto(SITE + "entrar.html"); await q.waitForTimeout(800);
      const guardadas = await q.evaluate(async () => {
        const r = [];
        for (const n of await caches.keys()) for (const k of await (await caches.open(n)).keys()) r.push(new URL(k.url).pathname);
        return { nomes: await caches.keys(), r };
      });
      const versaoSw = fs.readFileSync(path.join(__dirname, "..", "..", "docs", "sw.js"), "utf8").match(/VERSAO = "([^"]+)"/)[1];
      ok(guardadas.nomes.includes(versaoSw), "service worker: cache na versão " + versaoSw);
      ok(!guardadas.r.some(u => /(entrar|cadastro|personalizar|conta|ideias|grupos)\.html|vendor\/|conta-index|acompanhar\.js|ideias|grupos/.test(u)) &&
         !guardadas.r.some(u => /googleapis|identitytoolkit/.test(u)),
         "service worker: nada de conta nem do Firebase no cache");
      // Sem internet de verdade: além do modo offline do navegador, o servidor de teste
      // para, porque o modo offline nem sempre chega às requisições do próprio service
      // worker. Este é o último bloco e nada depois usa o servidor.
      await c.setOffline(true);
      servidor.kill();
      await new Promise(r => setTimeout(r, 300));
      await q.goto(SITE + "conta.html").catch(() => {});
      ok(await espera(q, "Sem conexão"), "service worker: conta sem internet mostra aviso");
      await q.goto(SITE + "oportunidade.html?id=" + umId); await q.waitForSelector("#op-titulo");
      ok(true, "service worker: oportunidade abre sem internet");
      await c.close();
    }
  } catch (e) {
    console.log("FALHA - exceção: " + e.stack); falhas++;
  } finally {
    await navegador.close(); servidor.kill();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTodos os testes passaram.");
  process.exit(falhas ? 1 : 0);
})();
