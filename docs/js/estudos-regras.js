// Radar de Oportunidades: quais eventos e chamadas combinam com cada estudo da
// pessoa e ideias de como adaptar o trabalho a cada um. Roda só no navegador
// dela (os estudos são privados e nada é enviado a outro serviço).
//
// O robô lê no edital as regras de submissão (item.leitura: inédito,
// republicação, idiomas, modalidades, temas e palavras frequentes). Aqui elas
// são cruzadas com o estudo:
//   1. só entram eventos com submissão, chamadas de artigos e prêmios;
//   2. a relevância vem das palavras-chave do estudo, das palavras do título,
//      das linhas de pesquisa do perfil e das áreas (pontos abaixo);
//   3. trabalho já apresentado ou publicado só volta a eventos que não pedem
//      trabalho inédito (ou que aceitam versão estendida).
// As ideias são regras simples, não texto gerado por IA: o botão "Pedir
// ideias a uma IA" monta um pedido para a pessoa colar no assistente que usar.
"use strict";
window.RADAR_ESTUDOS = (() => {
  const SITUACOES = { "em-desenvolvimento": "Em desenvolvimento", concluido: "Concluído",
                      apresentado: "Apresentado em evento", publicado: "Publicado" };
  const PAPEIS = { autor: "Autor(a)", coautor: "Coautor(a)", orientador: "Orientador(a)",
                   coorientador: "Coorientador(a)", banca: "Banca" };
  const TIPOS = { artigo: "Artigo", resumo: "Resumo ou trabalho em evento", capitulo: "Capítulo de livro", livro: "Livro",
                  tcc: "TCC", dissertacao: "Dissertação", tese: "Tese", projeto: "Projeto de pesquisa ou extensão",
                  relatorio: "Relatório técnico", poster: "Pôster", outro: "Outro" };
  const IDIOMAS = { pt: "Português", en: "Inglês", es: "Espanhol", outro: "Outro" };
  const MODALIDADES = { "resumo-expandido": "resumo expandido", resumo: "resumo", "artigo-completo": "artigo completo",
                        "artigo-curto": "artigo curto", poster: "pôster", "comunicacao-oral": "comunicação oral",
                        relato: "relato de experiência", minicurso: "minicurso ou oficina" };
  // Seções da página, nesta ordem.
  const SECOES = [
    { id: "andamento", titulo: "Em desenvolvimento", serve: e => e.papel !== "banca" && e.situacao === "em-desenvolvimento" && !orienta(e) },
    { id: "feitos", titulo: "Concluídos", serve: e => e.papel !== "banca" && e.situacao === "concluido" && !orienta(e) },
    { id: "eventos", titulo: "Apresentados ou publicados", serve: e => e.papel !== "banca" && ["apresentado", "publicado"].includes(e.situacao) && !orienta(e) },
    { id: "orientacoes", titulo: "Orientações", serve: e => orienta(e) },
    { id: "bancas", titulo: "Bancas", serve: e => e.papel === "banca" },
  ];
  const PARADAS = new Set(("a o as os de da do das dos e em no na nos nas um uma para por com sem sobre entre que se ao aos ou como " +
    "mais seu sua seus suas este esta esse essa the and for with from of to in on at by an analise estudo estudos caso " +
    "partir acerca atraves frente perspectiva perspectivas contribuicoes desafios brasil brasileira brasileiro").split(" "));
  const norm = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const limpo = t => " " + norm(t).replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const contem = (texto, termo) => { const t = limpo(termo).trim(); return t.length >= 3 && texto.includes(" " + t + " "); };
  const orienta = e => e.papel === "orientador" || e.papel === "coorientador";
  const anoAtual = () => new Date().getFullYear();

  function palavrasDoTitulo(titulo) {
    return [...new Set(limpo(titulo).trim().split(" ").filter(p => p.length >= 5 && !PARADAS.has(p)))];
  }

  // O tipo de oportunidade serve para estudos? Eventos com submissão, chamadas de
  // artigos e prêmios (de tese, dissertação, TCC ou artigo).
  function serveParaEstudo(item) {
    const m = item.marcadores || [];
    return m.includes("submissao") || m.includes("chamada-artigos") || item.tipo === "publicacao"
      || (item.tipo === "competicao" && /premio|concurso|award|prize/.test(norm(item.titulo)))
      || (item.tipo === "evento" && !!(item.leitura && (item.leitura.modalidades || item.leitura.temas)));
  }

  // Trabalho já apresentado ou publicado pode ir a este evento?
  function republicacao(item, estudo) {
    if (!["apresentado", "publicado"].includes(estudo.situacao)) return null;
    const l = item.leitura || {};
    if (l.republica) return "aceita";
    if (l.inedito) return "inedito";
    const outroIdioma = estudo.idioma && item.idioma && estudo.idioma !== item.idioma;
    const outroAno = estudo.ano && estudo.ano < anoAtual();
    return outroIdioma ? "idioma" : outroAno ? "ano" : "conferir";
  }

  // { pontos, por: [motivos] } ou null quando não combina.
  function relevancia(item, estudo, linhas = [], nomesAreas = {}) {
    const l = item.leitura || {};
    const texto = limpo([item.titulo, item.objeto, (l.temas || []).join(" "), (l.palavras || []).join(" ")].join(" "));
    let pontos = 0;
    const por = [];
    const chave = (estudo.palavras || []).filter(p => contem(texto, p));
    if (chave.length) { pontos += 3 * chave.length; por.push("palavra-chave “" + chave[0] + "”"); }
    const linha = linhas.filter(p => contem(texto, p));
    if (linha.length) { pontos += 2 * linha.length; por.push("linha de pesquisa “" + linha[0] + "”"); }
    const doTitulo = palavrasDoTitulo(estudo.titulo).filter(p => texto.includes(" " + p + " "));
    if (doTitulo.length) { pontos += Math.min(doTitulo.length, 4); if (!chave.length) por.push("tema do título (" + doTitulo.slice(0, 3).join(", ") + ")"); }
    const area = (item.areas || []).find(a => (estudo.areas || []).includes(a));
    if (area) { pontos += 2; por.push("área " + (nomesAreas[area] || area)); }
    else if ((item.areas || []).includes("geral") && (chave.length || doTitulo.length >= 2)) pontos += 1;
    return pontos >= 3 ? { pontos, por } : null;
  }

  // Ideias de adaptação, em frases curtas (regras, não IA).
  function ideias(item, estudo, rep) {
    const l = item.leitura || {}, modal = l.modalidades || [], r = [];
    const textoEstudo = limpo([estudo.titulo, estudo.resumo, (estudo.palavras || []).join(" ")].join(" "));
    const tema = (l.temas || []).find(t => palavrasDoTitulo(t).some(p => textoEstudo.includes(" " + p + " ")));
    if (tema) r.push(`Inscreva no eixo “${tema}”, que conversa com o trabalho.`);
    if (rep === "inedito") r.push("O edital pede trabalho inédito, ou seja, leve um recorte novo, dados atualizados ou outra análise. Não reenvie o mesmo texto.");
    if (rep === "aceita") r.push("O edital aceita versão estendida de trabalho já apresentado. Amplie a discussão e cite a versão anterior.");
    if (rep === "idioma") r.push("O evento é em outro idioma, isto é, o trabalho pode chegar a outro público. Confira no edital se aceita trabalho já apresentado.");
    if (rep === "ano") r.push(`O trabalho é de ${estudo.ano}. Atualize os dados e a revisão de literatura antes de reapresentar e confira se o edital aceita trabalho já apresentado.`);
    if (rep === "conferir") r.push("Confira no edital se ele aceita trabalho já apresentado ou publicado.");
    const grande = ["tese", "dissertacao", "tcc", "livro", "relatorio"].includes(estudo.tipo);
    if (estudo.situacao === "em-desenvolvimento") {
      r.push(modal.some(m => ["poster", "resumo", "resumo-expandido"].includes(m))
        ? "Pesquisa em andamento cabe bem em pôster ou resumo, com resultados parciais e próximos passos."
        : "Apresente resultados parciais e deixe claro o que ainda falta concluir.");
    } else if (grande && modal.includes("artigo-completo")) {
      r.push("Transforme um capítulo em artigo completo, com o recorte que mais conversa com o evento.");
    } else if (grande && modal.includes("resumo-expandido")) {
      r.push("Resuma o trabalho em resumo expandido com objetivo, método e principais resultados.");
    } else if (estudo.tipo === "artigo" && modal.includes("artigo-curto")) {
      r.push("Faça uma versão curta, com foco na contribuição principal.");
    }
    if ((l.idiomas || []).length && estudo.idioma && estudo.idioma !== "outro" && !l.idiomas.includes(estudo.idioma)) {
      r.push("O evento recebe trabalhos em " + listaE(l.idiomas.map(i => IDIOMAS[i].toLowerCase())) + ", ou seja, será preciso traduzir.");
    }
    if (item.tipo === "competicao") r.push("Confira se o trabalho cumpre o período de defesa ou de publicação exigido pelo prêmio.");
    if (orienta(estudo)) r.push("Proponha a submissão junto com quem você orientou, que pode apresentar o trabalho.");
    if (modal.length && !r.some(t => /pôster|resumo|artigo/.test(t))) {
      r.push("O evento aceita " + listaE(modal.map(m => MODALIDADES[m] || m)) + ".");
    }
    return r.slice(0, 5);
  }

  function listaE(l) { return l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " e " + l[l.length - 1]; }

  // Oportunidades abertas para o estudo, as mais relevantes primeiro.
  function combinar(itens, estudo, linhas = [], nomesAreas = {}) {
    if (estudo.papel === "banca" || estudo.alertas === false) return [];
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());  // dia em Brasília
    return itens.filter(i => serveParaEstudo(i) && (!i.prazo || i.prazo >= hoje)).map(item => {
      const rel = relevancia(item, estudo, linhas, nomesAreas);
      if (!rel) return null;
      const rep = republicacao(item, estudo);
      if (rep === "inedito" && estudo.situacao === "publicado") return null;  // publicado não volta a evento que pede inédito
      return { item, pontos: rel.pontos, por: rel.por, rep, ideias: ideias(item, estudo, rep) };
    }).filter(Boolean)
      .sort((a, b) => b.pontos - a.pontos || (a.item.prazo || "9999").localeCompare(b.item.prazo || "9999"));
  }

  // "Nova para o estudo": coletada depois da última visita à página.
  function nova(item, estudo) {
    const visto = estudo.visto_em && estudo.visto_em.toDate ? estudo.visto_em.toDate() : null;
    if (!visto || !item.coletado_em) return false;
    return item.coletado_em > visto.toISOString().slice(0, 10);
  }

  // Áreas potenciais de todo o histórico (estudos, orientações e bancas), da
  // mais citada para a menos citada.
  function areasPotenciais(estudos, termos, areasDoTexto) {
    const conta = {};
    for (const e of estudos) {
      const achadas = new Set([...(e.areas || []), ...areasDoTexto([e.titulo, e.resumo, (e.palavras || []).join(" ")].join(" "), termos)]);
      for (const a of achadas) conta[a] = (conta[a] || 0) + 1;
    }
    return Object.entries(conta).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([area, n]) => ({ area, n }));
  }

  // Pedido pronto para colar num assistente de IA (a pessoa escolhe qual).
  function pedidoIA(estudo, item) {
    const l = item.leitura || {};
    const linhas = [
      "Quero adaptar um trabalho acadêmico para submeter a uma oportunidade. Sugira como adequá-lo: eixo ou trilha, modalidade, ajustes no título e no resumo, o que acrescentar ou cortar e cuidados com ineditismo. Responda em português, em tópicos curtos.",
      "",
      "TRABALHO",
      "Título: " + estudo.titulo,
      "Tipo: " + (TIPOS[estudo.tipo] || estudo.tipo) + " · Situação: " + (SITUACOES[estudo.situacao] || estudo.situacao)
        + (estudo.ano ? " · Ano: " + estudo.ano : "") + (estudo.idioma ? " · Idioma: " + (IDIOMAS[estudo.idioma] || estudo.idioma) : ""),
      estudo.onde ? "Onde já foi apresentado ou publicado: " + estudo.onde : "",
      (estudo.palavras || []).length ? "Palavras-chave: " + estudo.palavras.join(", ") : "",
      estudo.resumo ? "Resumo: " + estudo.resumo : "",
      "",
      "OPORTUNIDADE",
      "Título: " + item.titulo,
      "Endereço do edital: " + item.link,
      item.prazo ? "Prazo: " + item.prazo.split("-").reverse().join("/") : "",
      (l.temas || []).length ? "Eixos ou temas lidos no edital: " + l.temas.join("; ") : "",
      (l.modalidades || []).length ? "Modalidades: " + l.modalidades.map(m => MODALIDADES[m] || m).join(", ") : "",
      (l.idiomas || []).length ? "Idiomas aceitos: " + l.idiomas.map(i => IDIOMAS[i]).join(", ") : "",
      l.inedito ? "O edital pede trabalho inédito." : "",
      l.republica ? "O edital aceita versão estendida de trabalho já apresentado." : "",
      "",
      "Leia o edital no endereço acima antes de responder, se puder.",
    ];
    return linhas.filter((x, i) => x !== "" || (linhas[i - 1] !== "" && i > 0)).join("\n").trim();
  }

  return { SITUACOES, PAPEIS, TIPOS, IDIOMAS, MODALIDADES, SECOES, serveParaEstudo, republicacao, relevancia,
           ideias, combinar, nova, areasPotenciais, pedidoIA, palavrasDoTitulo, norm };
})();
